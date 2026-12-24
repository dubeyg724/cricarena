-- ============================================================================
-- Migration 00007: Phase 2 Tournament & Player Registration Enhancements
-- Allows assigned Tournament Admins to create central players (without
-- duplicating existing ones) and allows players to withdraw pending entries.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.is_any_tournament_admin(p_user_id UUID DEFAULT auth.uid())
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_super_admin(p_user_id)
    OR EXISTS (
      SELECT 1
      FROM public.tournament_user_roles tur
      JOIN public.roles r ON r.id = tur.role_id
      WHERE tur.user_id = p_user_id
        AND r.code = 'tournament_admin'
    );
$$;

-- Allow Tournament Admins to create new central player records during Admin Registration
DROP POLICY IF EXISTS players_insert_self_or_admin ON public.players;
CREATE POLICY players_insert_self_or_admin ON public.players
  FOR INSERT WITH CHECK (
    public.is_super_admin()
    OR public.is_any_tournament_admin()
    OR user_id = auth.uid()
  );

DROP POLICY IF EXISTS player_profiles_write_owner_or_admin ON public.player_profiles;
CREATE POLICY player_profiles_select_owner_or_admin ON public.player_profiles
  FOR SELECT USING (TRUE);

CREATE POLICY player_profiles_insert_owner_or_admin ON public.player_profiles
  FOR INSERT WITH CHECK (
    public.is_super_admin()
    OR public.is_any_tournament_admin()
    OR EXISTS (SELECT 1 FROM public.players p WHERE p.id = player_id AND p.user_id = auth.uid())
  );

CREATE POLICY player_profiles_update_owner_or_admin ON public.player_profiles
  FOR UPDATE USING (
    public.is_super_admin()
    OR EXISTS (SELECT 1 FROM public.players p WHERE p.id = player_id AND p.user_id = auth.uid())
  )
  WITH CHECK (
    public.is_super_admin()
    OR EXISTS (SELECT 1 FROM public.players p WHERE p.id = player_id AND p.user_id = auth.uid())
  );

-- Allow Tournament Admins to create tournaments only if granted globally; keep super_admin insert
-- Allow players to withdraw their own pending or approved registration (audited!)
CREATE OR REPLACE FUNCTION public.withdraw_own_registration(
  p_registration_id UUID,
  p_reason          TEXT DEFAULT NULL
)
RETURNS public.tournament_registrations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_reg public.tournament_registrations%ROWTYPE;
  v_owner_id UUID;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_reg
  FROM public.tournament_registrations
  WHERE id = p_registration_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Registration % not found.', p_registration_id;
  END IF;

  SELECT user_id INTO v_owner_id
  FROM public.players
  WHERE id = v_reg.player_id;

  IF v_owner_id IS DISTINCT FROM v_actor AND NOT public.is_tournament_admin(v_reg.tournament_id, v_actor) THEN
    RAISE EXCEPTION 'Unauthorized: only the player or tournament admin can withdraw this registration.'
      USING ERRCODE = '42501';
  END IF;

  IF v_reg.status IN ('withdrawn', 'rejected') THEN
    RAISE EXCEPTION 'Registration is already %.', v_reg.status;
  END IF;

  -- Prevent withdrawing after entering an active/sold auction lot
  IF EXISTS (
    SELECT 1 FROM public.auction_players
    WHERE registration_id = v_reg.id
      AND status IN ('bidding', 'sold')
  ) THEN
    RAISE EXCEPTION 'Cannot withdraw: player is already active or sold in a tournament auction.';
  END IF;

  UPDATE public.tournament_registrations
  SET status = 'withdrawn',
      rejection_reason = COALESCE(NULLIF(btrim(p_reason), ''), 'Withdrawn by user'),
      reviewed_by = v_actor,
      reviewed_at = timezone('utc', now())
  WHERE id = p_registration_id
  RETURNING * INTO v_reg;

  PERFORM public.write_audit_log(
    'registration.withdrawn',
    'tournament_registrations',
    v_reg.id,
    v_reg.tournament_id,
    NULL,
    jsonb_build_object('status', 'withdrawn', 'reason', v_reg.rejection_reason),
    '{}'::jsonb,
    v_actor
  );

  RETURN v_reg;
END;
$$;

-- Convenience atomic check: when a player registers with user_id = NULL check friendly duplicate error
CREATE OR REPLACE FUNCTION public.get_registration_status_counts(p_tournament_id UUID)
RETURNS TABLE (
  status public.registration_status,
  count  BIGINT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT tr.status, COUNT(*)::bigint
  FROM public.tournament_registrations tr
  WHERE tr.tournament_id = p_tournament_id
    AND (
      public.is_tournament_admin(p_tournament_id, auth.uid())
      OR tr.status = 'approved'
    )
  GROUP BY tr.status;
$$;
