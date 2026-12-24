-- ============================================================================
-- Migration 00014: Account Requests, Notifications & Strict Super Admin RLS
-- - Adds public.account_requests (1 pending request per user, atomic review RPCs)
-- - Adds public.notifications (in-app notifications + Realtime publication)
-- - Enforces strict Super Admin-only permissions for tournaments & matches
-- - Adds safe player-signup trigger support for avatar_url + notifications
-- - Protects self-approval & self-role-escalation at the DB level
-- ============================================================================

-- 1. Account Request Status Enum
DO $$ BEGIN
  CREATE TYPE public.account_request_status AS ENUM (
    'pending',
    'approved',
    'rejected'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 2. public.account_requests
CREATE TABLE IF NOT EXISTS public.account_requests (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          UUID NOT NULL UNIQUE REFERENCES public.users(id) ON DELETE CASCADE,
  requested_role   public.role_code NOT NULL DEFAULT 'player',
  status           public.account_request_status NOT NULL DEFAULT 'pending',
  rejection_reason TEXT,
  reviewed_by      UUID REFERENCES public.users(id) ON DELETE SET NULL,
  reviewed_at      TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT chk_account_requests_player_only CHECK (requested_role = 'player'),
  CONSTRAINT chk_account_requests_rejection_reason CHECK (
    status <> 'rejected' OR NULLIF(btrim(COALESCE(rejection_reason, '')), '') IS NOT NULL
  )
);

CREATE INDEX IF NOT EXISTS idx_account_requests_status_created
  ON public.account_requests(status, created_at DESC);

DROP TRIGGER IF EXISTS trg_account_requests_updated_at ON public.account_requests;
CREATE TRIGGER trg_account_requests_updated_at
  BEFORE UPDATE ON public.account_requests
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 3. public.notifications
CREATE TABLE IF NOT EXISTS public.notifications (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  type              TEXT NOT NULL,
  title             TEXT NOT NULL,
  message           TEXT NOT NULL,
  entity_type       TEXT,
  entity_id         UUID,
  is_read           BOOLEAN NOT NULL DEFAULT FALSE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT chk_notifications_type_nonempty CHECK (btrim(type) <> ''),
  CONSTRAINT chk_notifications_title_nonempty CHECK (btrim(title) <> ''),
  CONSTRAINT chk_notifications_message_nonempty CHECK (btrim(message) <> '')
);

CREATE INDEX IF NOT EXISTS idx_notifications_recipient_created
  ON public.notifications(recipient_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notifications_recipient_unread
  ON public.notifications(recipient_user_id)
  WHERE is_read = FALSE;

-- Prevent duplicate notifications for the same recipient + type + entity
CREATE UNIQUE INDEX IF NOT EXISTS uq_notifications_dedup
  ON public.notifications(recipient_user_id, type, entity_id)
  WHERE entity_id IS NOT NULL;

-- 4. Enable RLS on new tables
ALTER TABLE public.account_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

-- account_requests RLS:
--   - Applicants can read only their own request
--   - Only Super Admin can read all requests and manage them (via RPCs too)
DROP POLICY IF EXISTS ar_select_self_or_super_admin ON public.account_requests;
CREATE POLICY ar_select_self_or_super_admin ON public.account_requests
  FOR SELECT USING (user_id = auth.uid() OR public.is_super_admin());

DROP POLICY IF EXISTS ar_manage_super_admin ON public.account_requests;
CREATE POLICY ar_manage_super_admin ON public.account_requests
  FOR ALL USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

-- notifications RLS:
--   - Users can read & mark-read only their own notifications
--   - Inserts/deletes go through SECURITY DEFINER RPCs or Super Admin
DROP POLICY IF EXISTS notifications_select_own ON public.notifications;
CREATE POLICY notifications_select_own ON public.notifications
  FOR SELECT USING (recipient_user_id = auth.uid());

DROP POLICY IF EXISTS notifications_update_own_read ON public.notifications;
CREATE POLICY notifications_update_own_read ON public.notifications
  FOR UPDATE USING (recipient_user_id = auth.uid())
  WITH CHECK (recipient_user_id = auth.uid());

DROP POLICY IF EXISTS notifications_delete_own ON public.notifications;
CREATE POLICY notifications_delete_own ON public.notifications
  FOR DELETE USING (recipient_user_id = auth.uid() OR public.is_super_admin());

-- Prevent users from mutating notification content when marking as read
CREATE OR REPLACE FUNCTION public.prevent_notification_content_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_super_admin(auth.uid()) THEN
    IF NEW.recipient_user_id IS DISTINCT FROM OLD.recipient_user_id
       OR NEW.type IS DISTINCT FROM OLD.type
       OR NEW.title IS DISTINCT FROM OLD.title
       OR NEW.message IS DISTINCT FROM OLD.message
       OR NEW.entity_type IS DISTINCT FROM OLD.entity_type
       OR NEW.entity_id IS DISTINCT FROM OLD.entity_id THEN
      RAISE EXCEPTION 'Unauthorized: only read status can be updated on notifications.'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notifications_guard ON public.notifications;
CREATE TRIGGER trg_notifications_guard
  BEFORE UPDATE ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION public.prevent_notification_content_mutation();

-- 5. Add notifications & account_requests to Supabase Realtime publication if present
DO $$
DECLARE
  v_table TEXT;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH v_table IN ARRAY ARRAY['notifications', 'account_requests']
    LOOP
      IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = v_table
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_table);
      END IF;
    END LOOP;
  END IF;
END $$;

-- 6. Strict Super Admin-only RLS for tournaments, tournament_settings & matches
DROP POLICY IF EXISTS tournaments_insert_super_admin ON public.tournaments;
DROP POLICY IF EXISTS tournaments_update_admin ON public.tournaments;
DROP POLICY IF EXISTS tournaments_delete_super_admin ON public.tournaments;

CREATE POLICY tournaments_insert_super_admin ON public.tournaments
  FOR INSERT WITH CHECK (public.is_super_admin());

CREATE POLICY tournaments_update_super_admin ON public.tournaments
  FOR UPDATE USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

CREATE POLICY tournaments_delete_super_admin ON public.tournaments
  FOR DELETE USING (public.is_super_admin());

DROP POLICY IF EXISTS tournament_settings_manage_admin ON public.tournament_settings;
DROP POLICY IF EXISTS tournament_settings_manage_super_admin ON public.tournament_settings;

CREATE POLICY tournament_settings_manage_super_admin ON public.tournament_settings
  FOR ALL USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS matches_manage_admin ON public.matches;
DROP POLICY IF EXISTS matches_manage_super_admin ON public.matches;

CREATE POLICY matches_manage_super_admin ON public.matches
  FOR ALL USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

-- Prevent non-Super Admin users from editing their own role rows directly
DROP POLICY IF EXISTS tur_manage_admin ON public.tournament_user_roles;
CREATE POLICY tur_manage_super_admin ON public.tournament_user_roles
  FOR ALL USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

-- 7. Update auth sync trigger to also create account_requests row & notify Super Admins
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
  v_avatar_url     TEXT;
  v_initial_status public.account_status;
  v_player_id      UUID;
  v_request_id     UUID;
  v_admin_id       UUID;
BEGIN
  v_signup_type := lower(btrim(COALESCE(NEW.raw_user_meta_data ->> 'signup_type', '')));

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

  v_avatar_url := NULLIF(btrim(COALESCE(NEW.raw_user_meta_data ->> 'avatar_url', '')), '');

  IF v_signup_type = 'player' THEN
    v_initial_status := 'pending_approval';
  ELSE
    v_initial_status := 'active';
  END IF;

  -- Enforce unique phone/email across existing central players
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

  INSERT INTO public.user_profiles (user_id, full_name, display_name, avatar_url)
  VALUES (NEW.id, v_full_name, v_full_name, v_avatar_url)
  ON CONFLICT (user_id) DO NOTHING;

  IF v_signup_type = 'player' THEN
    -- Server always assigns ONLY the restricted 'player' role on public registration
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
      INSERT INTO public.player_profiles (player_id, avatar_url)
      VALUES (v_player_id, v_avatar_url)
      ON CONFLICT (player_id) DO NOTHING;
    END IF;

    INSERT INTO public.account_requests (user_id, requested_role, status)
    VALUES (NEW.id, 'player', 'pending')
    ON CONFLICT (user_id) DO NOTHING
    RETURNING id INTO v_request_id;

    -- Notify all active Super Admins without duplicating
    IF v_request_id IS NOT NULL THEN
      FOR v_admin_id IN
        SELECT ur.user_id
        FROM public.user_roles ur
        JOIN public.roles r ON r.id = ur.role_id
        JOIN public.users u ON u.id = ur.user_id
        WHERE r.code = 'super_admin'
          AND u.status = 'active'
      LOOP
        INSERT INTO public.notifications (
          recipient_user_id,
          type,
          title,
          message,
          entity_type,
          entity_id
        )
        VALUES (
          v_admin_id,
          'account_request_received',
          'New player account request',
          'New player account request received from ' || v_full_name || '.',
          'account_request',
          v_request_id
        )
        ON CONFLICT (recipient_user_id, type, entity_id) WHERE entity_id IS NOT NULL DO NOTHING;
      END LOOP;
    END IF;

    PERFORM public.write_audit_log(
      'player.signup_requested',
      'account_requests',
      v_request_id,
      NULL,
      NULL,
      jsonb_build_object(
        'requested_role', 'player',
        'status', 'pending'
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

-- 8. Backfill account_requests rows for any existing pending_approval users
INSERT INTO public.account_requests (user_id, requested_role, status)
SELECT u.id, 'player', 'pending'
FROM public.users u
WHERE u.status = 'pending_approval'
ON CONFLICT (user_id) DO NOTHING;

-- 9. Atomic RPC: approve_account_request (Super Admin only)
CREATE OR REPLACE FUNCTION public.approve_account_request(
  p_request_id UUID
)
RETURNS public.account_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor          UUID := auth.uid();
  v_req            public.account_requests%ROWTYPE;
  v_player_role_id UUID;
  v_player_name    TEXT;
  v_admin_id       UUID;
BEGIN
  IF v_actor IS NULL OR NOT public.is_super_admin(v_actor) THEN
    RAISE EXCEPTION 'Unauthorized: only Global Super Admin can approve account requests.'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_req
  FROM public.account_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Account request not found.';
  END IF;

  IF v_req.user_id = v_actor THEN
    RAISE EXCEPTION 'You cannot approve your own account request.';
  END IF;

  IF v_req.status <> 'pending' THEN
    RAISE EXCEPTION 'Account request has already been %.', v_req.status;
  END IF;

  UPDATE public.account_requests
  SET status = 'approved',
      rejection_reason = NULL,
      reviewed_by = v_actor,
      reviewed_at = timezone('utc', now())
  WHERE id = p_request_id
  RETURNING * INTO v_req;

  UPDATE public.users
  SET status = 'active'
  WHERE id = v_req.user_id;

  SELECT id INTO v_player_role_id FROM public.roles WHERE code = 'player';
  IF v_player_role_id IS NOT NULL THEN
    INSERT INTO public.user_roles (user_id, role_id, assigned_by)
    VALUES (v_req.user_id, v_player_role_id, v_actor)
    ON CONFLICT (user_id, role_id) DO NOTHING;
  END IF;

  UPDATE public.players
  SET is_active = TRUE
  WHERE user_id = v_req.user_id;

  SELECT full_name INTO v_player_name
  FROM public.user_profiles
  WHERE user_id = v_req.user_id;
  v_player_name := COALESCE(NULLIF(btrim(v_player_name), ''), 'Player');

  -- Notify applicant
  INSERT INTO public.notifications (
    recipient_user_id,
    type,
    title,
    message,
    entity_type,
    entity_id
  )
  VALUES (
    v_req.user_id,
    'account_request_approved',
    'Account Approved',
    'Your player account has been approved. You can now sign in to CricArena.',
    'account_request',
    v_req.id
  )
  ON CONFLICT (recipient_user_id, type, entity_id) WHERE entity_id IS NOT NULL DO NOTHING;

  -- Mark corresponding Super Admin pending notifications as read & add confirmation
  UPDATE public.notifications
  SET is_read = TRUE
  WHERE entity_type = 'account_request'
    AND entity_id = v_req.id
    AND type = 'account_request_received';

  FOR v_admin_id IN
    SELECT ur.user_id
    FROM public.user_roles ur
    JOIN public.roles r ON r.id = ur.role_id
    WHERE r.code = 'super_admin'
  LOOP
    INSERT INTO public.notifications (
      recipient_user_id,
      type,
      title,
      message,
      entity_type,
      entity_id
    )
    VALUES (
      v_admin_id,
      'account_request_approved_admin',
      'Player Account Approved',
      v_player_name || '''s account has been approved.',
      'account_request',
      v_req.id
    )
    ON CONFLICT (recipient_user_id, type, entity_id) WHERE entity_id IS NOT NULL DO NOTHING;
  END LOOP;

  PERFORM public.write_audit_log(
    'player.signup_approved',
    'account_requests',
    v_req.id,
    NULL,
    jsonb_build_object('status', 'pending'),
    jsonb_build_object('status', 'approved'),
    '{}'::jsonb,
    v_actor
  );

  RETURN v_req;
END;
$$;

-- 10. Atomic RPC: reject_account_request (Super Admin only, reason required)
CREATE OR REPLACE FUNCTION public.reject_account_request(
  p_request_id UUID,
  p_reason     TEXT
)
RETURNS public.account_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor      UUID := auth.uid();
  v_req        public.account_requests%ROWTYPE;
  v_clean_rsn  TEXT := NULLIF(btrim(COALESCE(p_reason, '')), '');
BEGIN
  IF v_actor IS NULL OR NOT public.is_super_admin(v_actor) THEN
    RAISE EXCEPTION 'Unauthorized: only Global Super Admin can reject account requests.'
      USING ERRCODE = '42501';
  END IF;

  IF v_clean_rsn IS NULL THEN
    RAISE EXCEPTION 'A rejection reason is required.';
  END IF;

  SELECT * INTO v_req
  FROM public.account_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Account request not found.';
  END IF;

  IF v_req.user_id = v_actor THEN
    RAISE EXCEPTION 'You cannot reject your own account request.';
  END IF;

  IF v_req.status <> 'pending' THEN
    RAISE EXCEPTION 'Account request has already been %.', v_req.status;
  END IF;

  UPDATE public.account_requests
  SET status = 'rejected',
      rejection_reason = v_clean_rsn,
      reviewed_by = v_actor,
      reviewed_at = timezone('utc', now())
  WHERE id = p_request_id
  RETURNING * INTO v_req;

  UPDATE public.users
  SET status = 'deactivated'
  WHERE id = v_req.user_id;

  UPDATE public.players
  SET is_active = FALSE
  WHERE user_id = v_req.user_id;

  -- Notify applicant with exact reason
  INSERT INTO public.notifications (
    recipient_user_id,
    type,
    title,
    message,
    entity_type,
    entity_id
  )
  VALUES (
    v_req.user_id,
    'account_request_rejected',
    'Account Request Rejected',
    'Your account request has been rejected. Reason: ' || v_clean_rsn,
    'account_request',
    v_req.id
  )
  ON CONFLICT (recipient_user_id, type, entity_id) WHERE entity_id IS NOT NULL DO NOTHING;

  -- Mark corresponding Super Admin pending notifications as read
  UPDATE public.notifications
  SET is_read = TRUE
  WHERE entity_type = 'account_request'
    AND entity_id = v_req.id
    AND type = 'account_request_received';

  PERFORM public.write_audit_log(
    'player.signup_rejected',
    'account_requests',
    v_req.id,
    NULL,
    jsonb_build_object('status', 'pending'),
    jsonb_build_object('status', 'rejected'),
    '{}'::jsonb,
    v_actor
  );

  RETURN v_req;
END;
$$;

-- 11. Safe immutable-log guard allowing ONLY service-role permanent-deletion anonymization
--     of actor_user_id/created_by -> NULL while still prohibiting ALL DELETEs & edits.
CREATE OR REPLACE FUNCTION public.prevent_audit_log_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND current_setting('cricarena.anonymizing_deleted_user', true) = 'on'
     AND NEW.id = OLD.id
     AND NEW.action = OLD.action
     AND NEW.entity_type = OLD.entity_type
     AND NEW.old_values IS NOT DISTINCT FROM OLD.old_values
     AND NEW.new_values IS NOT DISTINCT FROM OLD.new_values
     AND NEW.created_at = OLD.created_at THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Table % is immutable; % operations are prohibited.', TG_TABLE_NAME, TG_OP
    USING ERRCODE = '55000';
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON public.audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_log_mutation();

CREATE OR REPLACE FUNCTION public.prevent_ledger_user_clear_only()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND current_setting('cricarena.anonymizing_deleted_user', true) = 'on'
     AND NEW.id = OLD.id THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Table % is immutable; % operations are prohibited.', TG_TABLE_NAME, TG_OP
    USING ERRCODE = '55000';
END;
$$;

DROP TRIGGER IF EXISTS trg_purse_transactions_immutable ON public.purse_transactions;
CREATE TRIGGER trg_purse_transactions_immutable
  BEFORE UPDATE OR DELETE ON public.purse_transactions
  FOR EACH ROW EXECUTE FUNCTION public.prevent_ledger_user_clear_only();

-- 12. Helper RPC: prepare_user_for_permanent_delete (releases personal data before auth.users deletion)
--     Called strictly by server-side service_role / Super Admin deletion action.
--     No PII is stored in audit logs.
CREATE OR REPLACE FUNCTION public.prepare_user_for_permanent_delete(
  p_target_user_id UUID,
  p_actor_id       UUID DEFAULT auth.uid()
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_player_id      UUID;
  v_has_history    BOOLEAN := FALSE;
  v_player_action  TEXT := 'none';
  v_super_count    INT := 0;
  v_target_is_sa   BOOLEAN := FALSE;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.users WHERE id = p_target_user_id) THEN
    RAISE EXCEPTION 'Target user not found.';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.roles r ON r.id = ur.role_id
    WHERE ur.user_id = p_target_user_id
      AND r.code = 'super_admin'
  ) INTO v_target_is_sa;

  IF v_target_is_sa THEN
    SELECT COUNT(*) INTO v_super_count
    FROM public.user_roles ur
    JOIN public.roles r ON r.id = ur.role_id
    WHERE r.code = 'super_admin';

    IF v_super_count <= 1 THEN
      RAISE EXCEPTION 'Cannot delete the last remaining Global Super Admin account.';
    END IF;
  END IF;

  IF EXISTS (SELECT 1 FROM public.auction_bids WHERE bidder_user_id = p_target_user_id) THEN
    RAISE EXCEPTION 'Cannot permanently delete a user who has placed committed auction bids.';
  END IF;

  -- Check linked central player row
  SELECT id INTO v_player_id
  FROM public.players
  WHERE user_id = p_target_user_id;

  IF v_player_id IS NOT NULL THEN
    SELECT (
      EXISTS (SELECT 1 FROM public.tournament_registrations WHERE player_id = v_player_id)
      OR EXISTS (SELECT 1 FROM public.team_members WHERE player_id = v_player_id)
      OR EXISTS (SELECT 1 FROM public.auction_players WHERE player_id = v_player_id)
      OR EXISTS (SELECT 1 FROM public.deliveries WHERE bowler_id = v_player_id OR striker_id = v_player_id OR non_striker_id = v_player_id)
      OR EXISTS (SELECT 1 FROM public.player_match_batting_stats WHERE player_id = v_player_id)
      OR EXISTS (SELECT 1 FROM public.player_match_bowling_stats WHERE player_id = v_player_id)
      OR EXISTS (SELECT 1 FROM public.player_match_fielding_stats WHERE player_id = v_player_id)
    ) INTO v_has_history;

    IF v_has_history THEN
      -- Preserve referential integrity for completed match/auction history while releasing all PII
      UPDATE public.players
      SET user_id = NULL,
          primary_email = NULL,
          primary_phone = NULL,
          full_name = 'Deleted Player',
          date_of_birth = NULL,
          is_active = FALSE
      WHERE id = v_player_id;

      DELETE FROM public.player_profiles WHERE player_id = v_player_id;
      v_player_action := 'anonymized';
    ELSE
      DELETE FROM public.players WHERE id = v_player_id;
      v_player_action := 'deleted';
    END IF;
  END IF;

  -- Enable transaction-local anonymization flag ONLY to clear user FK references on immutable logs
  PERFORM set_config('cricarena.anonymizing_deleted_user', 'on', TRUE);

  UPDATE public.audit_logs
  SET actor_user_id = NULL
  WHERE actor_user_id = p_target_user_id;

  UPDATE public.audit_logs
  SET entity_id = NULL
  WHERE entity_type = 'users' AND entity_id = p_target_user_id;

  UPDATE public.purse_transactions
  SET created_by = NULL
  WHERE created_by = p_target_user_id;

  PERFORM set_config('cricarena.anonymizing_deleted_user', 'off', TRUE);

  -- Non-PII security event
  INSERT INTO public.audit_logs (
    actor_user_id,
    entity_type,
    entity_id,
    action,
    old_values,
    new_values,
    metadata
  ) VALUES (
    p_actor_id,
    'users',
    NULL,
    'user.permanently_deleted',
    NULL,
    jsonb_build_object('player_action', v_player_action),
    '{}'::jsonb
  );

  RETURN jsonb_build_object('player_action', v_player_action);
END;
$$;

REVOKE ALL ON FUNCTION public.prepare_user_for_permanent_delete(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prepare_user_for_permanent_delete(UUID, UUID) TO service_role;

-- Reload PostgREST schema cache so new tables and RPCs are immediately visible
NOTIFY pgrst, 'reload schema';
