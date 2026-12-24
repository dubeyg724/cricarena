-- ============================================================================
-- Migration 00012: Simplified Player Signup (Name, Phone, Password, Optional Email)
-- Removes email/phone verification flags and replaces pending_verification
-- with pending_approval so Super Admin approves players before they can sign in.
-- ============================================================================

-- 1. Rename account_status enum value: pending_verification -> pending_approval
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_enum e
    JOIN pg_type t ON t.oid = e.enumtypid
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public'
      AND t.typname = 'account_status'
      AND e.enumlabel = 'pending_verification'
  ) THEN
    ALTER TYPE public.account_status RENAME VALUE 'pending_verification' TO 'pending_approval';
  END IF;
END $$;

-- 2. Shared phone normalization helper (matches src/lib/phone.ts)
CREATE OR REPLACE FUNCTION public.normalize_phone(p_phone TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_digits TEXT;
BEGIN
  v_digits := NULLIF(regexp_replace(COALESCE(p_phone, ''), '\D', '', 'g'), '');
  IF v_digits IS NULL THEN
    RETURN NULL;
  END IF;

  IF length(v_digits) = 10 THEN
    RETURN '+91' || v_digits;
  ELSIF length(v_digits) = 11 AND left(v_digits, 1) = '0' THEN
    RETURN '+91' || substr(v_digits, 2);
  ELSIF length(v_digits) = 12 AND left(v_digits, 2) = '91' THEN
    RETURN '+' || v_digits;
  END IF;

  RETURN '+' || v_digits;
END;
$$;

-- 3. Allow nullable email on public.users & remove email_verified verification flag
ALTER TABLE public.users
  ALTER COLUMN email DROP NOT NULL;

-- Remove old email_verified trigger check before dropping the column
CREATE OR REPLACE FUNCTION public.prevent_user_privilege_escalation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_super_admin(auth.uid()) AND auth.uid() IS NOT NULL THEN
    IF NEW.status IS DISTINCT FROM OLD.status THEN
      RAISE EXCEPTION 'Unauthorized: only Global Super Admin can change account status.'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

ALTER TABLE public.users
  DROP COLUMN IF EXISTS email_verified;

-- Ensure normalized phone values are unique across all users and players
UPDATE public.users
SET phone = public.normalize_phone(phone)
WHERE phone IS NOT NULL AND phone IS DISTINCT FROM public.normalize_phone(phone);

UPDATE public.players
SET primary_phone = public.normalize_phone(primary_phone)
WHERE primary_phone IS NOT NULL AND primary_phone IS DISTINCT FROM public.normalize_phone(primary_phone);

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_phone_normalized_unique
  ON public.users (public.normalize_phone(phone))
  WHERE phone IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_players_phone_normalized_unique
  ON public.players (public.normalize_phone(primary_phone))
  WHERE primary_phone IS NOT NULL;

-- Normalize phone on direct writes to public.users and public.players
CREATE OR REPLACE FUNCTION public.normalize_user_contact()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.email := NULLIF(lower(btrim(COALESCE(NEW.email::text, ''))), '');
  NEW.phone := public.normalize_phone(NEW.phone);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_users_normalize_contact ON public.users;
CREATE TRIGGER trg_users_normalize_contact
  BEFORE INSERT OR UPDATE OF email, phone ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.normalize_user_contact();

CREATE OR REPLACE FUNCTION public.normalize_player_contact()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.primary_email := NULLIF(lower(btrim(COALESCE(NEW.primary_email::text, ''))), '');
  NEW.primary_phone := public.normalize_phone(NEW.primary_phone);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_players_normalize_contact ON public.players;
CREATE TRIGGER trg_players_normalize_contact
  BEFORE INSERT OR UPDATE OF primary_email, primary_phone ON public.players
  FOR EACH ROW EXECUTE FUNCTION public.normalize_player_contact();

-- 4. Update auth sync trigger:
--    - Supports player signup with name + phone + password (+ optional email)
--    - Marks new player signups as 'pending_approval' (no email/phone verification)
--    - Creates linked inactive player record so phone/email are uniquely reserved
--    - Logs player.signup_requested for Super Admin visibility
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_viewer_role_id UUID;
  v_player_role_id UUID;
  v_signup_type    TEXT;
  v_raw_email      TEXT;
  v_contact_email  TEXT;
  v_contact_phone  TEXT;
  v_full_name      TEXT;
  v_initial_status public.account_status;
  v_player_id      UUID;
BEGIN
  v_signup_type := lower(btrim(COALESCE(NEW.raw_user_meta_data ->> 'signup_type', '')));

  -- Prefer explicit contact_email metadata; ignore synthetic internal auth emails
  v_raw_email := COALESCE(
    NULLIF(lower(btrim(COALESCE(NEW.raw_user_meta_data ->> 'contact_email', ''))), ''),
    CASE
      WHEN NEW.email IS NOT NULL AND lower(NEW.email::text) NOT LIKE '%@players.cricarena.local'
        THEN lower(btrim(NEW.email::text))
      ELSE NULL
    END
  );
  v_contact_email := NULLIF(v_raw_email, '');

  v_contact_phone := public.normalize_phone(
    COALESCE(
      NULLIF(btrim(COALESCE(NEW.raw_user_meta_data ->> 'contact_phone', '')), ''),
      NULLIF(btrim(COALESCE(NEW.phone, '')), '')
    )
  );

  v_full_name := COALESCE(
    NULLIF(btrim(COALESCE(NEW.raw_user_meta_data ->> 'full_name', '')), ''),
    CASE WHEN v_contact_email IS NOT NULL THEN split_part(v_contact_email, '@', 1) ELSE NULL END,
    v_contact_phone,
    'Player'
  );

  IF v_signup_type = 'player' THEN
    v_initial_status := 'pending_approval';
  ELSE
    v_initial_status := 'active';
  END IF;

  -- Cross-table uniqueness guard for players created directly by admins (with user_id = NULL)
  IF v_signup_type = 'player' THEN
    IF v_contact_phone IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.players p
      WHERE public.normalize_phone(p.primary_phone) = v_contact_phone
        AND p.user_id IS DISTINCT FROM NEW.id
    ) THEN
      RAISE EXCEPTION 'This phone number is already registered for another player.'
        USING ERRCODE = '23505';
    END IF;

    IF v_contact_email IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.players p
      WHERE lower(p.primary_email::text) = v_contact_email
        AND p.user_id IS DISTINCT FROM NEW.id
    ) THEN
      RAISE EXCEPTION 'This email address is already registered for another player.'
        USING ERRCODE = '23505';
    END IF;
  END IF;

  INSERT INTO public.users (id, email, phone, status)
  VALUES (
    NEW.id,
    v_contact_email,
    v_contact_phone,
    v_initial_status
  )
  ON CONFLICT (id) DO UPDATE
    SET email = COALESCE(EXCLUDED.email, public.users.email),
        phone = COALESCE(EXCLUDED.phone, public.users.phone),
        updated_at = timezone('utc', now());

  INSERT INTO public.user_profiles (user_id, full_name, display_name)
  VALUES (NEW.id, v_full_name, v_full_name)
  ON CONFLICT (user_id) DO NOTHING;

  IF v_signup_type = 'player' THEN
    SELECT id INTO v_player_role_id FROM public.roles WHERE code = 'player';
    IF v_player_role_id IS NOT NULL THEN
      INSERT INTO public.user_roles (user_id, role_id)
      VALUES (NEW.id, v_player_role_id)
      ON CONFLICT (user_id, role_id) DO NOTHING;
    END IF;

    INSERT INTO public.players (
      player_code,
      user_id,
      primary_email,
      primary_phone,
      full_name,
      is_active,
      created_by
    )
    VALUES (
      '',
      NEW.id,
      v_contact_email,
      v_contact_phone,
      v_full_name,
      FALSE,
      NEW.id
    )
    ON CONFLICT (user_id) DO NOTHING
    RETURNING id INTO v_player_id;

    IF v_player_id IS NOT NULL THEN
      INSERT INTO public.player_profiles (player_id)
      VALUES (v_player_id)
      ON CONFLICT (player_id) DO NOTHING;
    END IF;

    PERFORM public.write_audit_log(
      'player.signup_requested',
      'users',
      NEW.id,
      NULL,
      NULL,
      jsonb_build_object(
        'full_name', v_full_name,
        'phone', v_contact_phone,
        'email', v_contact_email,
        'status', 'pending_approval'
      ),
      '{}'::jsonb,
      NEW.id
    );
  ELSE
    SELECT id INTO v_viewer_role_id FROM public.roles WHERE code = 'public_viewer';
    IF v_viewer_role_id IS NOT NULL THEN
      INSERT INTO public.user_roles (user_id, role_id)
      VALUES (NEW.id, v_viewer_role_id)
      ON CONFLICT (user_id, role_id) DO NOTHING;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- 5. Sync linked player activation when Super Admin approves / suspends / deactivates
CREATE OR REPLACE FUNCTION public.update_user_account_status(
  p_target_user_id UUID,
  p_new_status     public.account_status,
  p_reason         TEXT DEFAULT NULL
)
RETURNS public.users
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_old_status public.account_status;
  v_user public.users%ROWTYPE;
BEGIN
  IF v_actor IS NULL OR NOT public.is_super_admin(v_actor) THEN
    RAISE EXCEPTION 'Unauthorized: Global Super Admin access required to update account status.'
      USING ERRCODE = '42501';
  END IF;

  IF p_target_user_id = v_actor AND p_new_status IN ('suspended', 'deactivated', 'pending_approval') THEN
    RAISE EXCEPTION 'Cannot suspend, deactivate, or mark your own Super Admin account pending.';
  END IF;

  SELECT status INTO v_old_status FROM public.users WHERE id = p_target_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'User % not found.', p_target_user_id;
  END IF;

  UPDATE public.users
  SET status = p_new_status
  WHERE id = p_target_user_id
  RETURNING * INTO v_user;

  -- Activate or deactivate the linked player profile in sync with account approval
  UPDATE public.players
  SET is_active = (p_new_status = 'active')
  WHERE user_id = p_target_user_id;

  PERFORM public.write_audit_log(
    CASE
      WHEN v_old_status = 'pending_approval' AND p_new_status = 'active' THEN 'player.signup_approved'
      WHEN v_old_status = 'pending_approval' AND p_new_status = 'deactivated' THEN 'player.signup_rejected'
      ELSE 'user.status_updated'
    END,
    'users',
    v_user.id,
    NULL,
    jsonb_build_object('status', v_old_status),
    jsonb_build_object('status', p_new_status, 'reason', p_reason),
    '{}'::jsonb,
    v_actor
  );

  RETURN v_user;
END;
$$;

-- 6. Hide unapproved/inactive players from public listing until Super Admin approves
DROP POLICY IF EXISTS players_select_all ON public.players;
CREATE POLICY players_select_all ON public.players
  FOR SELECT USING (
    is_active = TRUE
    OR user_id = auth.uid()
    OR public.is_super_admin()
    OR public.is_any_tournament_admin()
  );
