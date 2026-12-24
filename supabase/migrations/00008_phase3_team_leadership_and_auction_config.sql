-- ============================================================================
-- Migration 00008: Phase 3 Team Leadership & Auction Configuration RPCs
-- Multi-Tournament Cricket Management Platform (CricArena)
-- ============================================================================

-- Add explicit vice_captain_player_id on tournament_teams for fast lookups
ALTER TABLE public.tournament_teams
  ADD COLUMN IF NOT EXISTS vice_captain_player_id UUID REFERENCES public.players(id) ON DELETE SET NULL;

-- Ensure Tournament Admins can also create/manage teams? Keep global teams Super Admin write,
-- tournament_teams & team_members writable by assigned Tournament Admin (already in 00005).
-- Add atomic RPC: assign_team_leadership (captain + vice-captain + squad role sync)
CREATE OR REPLACE FUNCTION public.assign_team_leadership(
  p_tournament_team_id     UUID,
  p_captain_player_id      UUID DEFAULT NULL,
  p_vice_captain_player_id UUID DEFAULT NULL
)
RETURNS public.tournament_teams
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_tt public.tournament_teams%ROWTYPE;
  v_cap_user_id UUID;
  v_cap_role_id UUID;
BEGIN
  SELECT * INTO v_tt
  FROM public.tournament_teams
  WHERE id = p_tournament_team_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tournament team % not found.', p_tournament_team_id;
  END IF;

  IF NOT public.is_tournament_admin(v_tt.tournament_id, v_actor) THEN
    RAISE EXCEPTION 'Unauthorized: admin access required to assign team leadership.'
      USING ERRCODE = '42501';
  END IF;

  IF p_captain_player_id IS NOT NULL AND p_vice_captain_player_id IS NOT NULL
     AND p_captain_player_id = p_vice_captain_player_id THEN
    RAISE EXCEPTION 'Captain and vice-captain must be different players.';
  END IF;

  -- Validate captain belongs to this team's squad if assigned
  IF p_captain_player_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.team_members
      WHERE tournament_team_id = v_tt.id
        AND player_id = p_captain_player_id
        AND is_active = TRUE
    ) THEN
      RAISE EXCEPTION 'Captain must be an active member of this team''s squad first.';
    END IF;
    SELECT user_id INTO v_cap_user_id FROM public.players WHERE id = p_captain_player_id;
  END IF;

  -- Validate vice-captain belongs to this team's squad if assigned
  IF p_vice_captain_player_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.team_members
      WHERE tournament_team_id = v_tt.id
        AND player_id = p_vice_captain_player_id
        AND is_active = TRUE
    ) THEN
      RAISE EXCEPTION 'Vice-captain must be an active member of this team''s squad first.';
    END IF;
  END IF;

  -- Reset previous captain/vice-captain squad roles on this team
  UPDATE public.team_members
  SET squad_role = 'player'
  WHERE tournament_team_id = v_tt.id
    AND squad_role IN ('captain', 'vice_captain');

  IF p_captain_player_id IS NOT NULL THEN
    UPDATE public.team_members
    SET squad_role = 'captain'
    WHERE tournament_team_id = v_tt.id AND player_id = p_captain_player_id;
  END IF;

  IF p_vice_captain_player_id IS NOT NULL THEN
    UPDATE public.team_members
    SET squad_role = 'vice_captain'
    WHERE tournament_team_id = v_tt.id AND player_id = p_vice_captain_player_id;
  END IF;

  UPDATE public.tournament_teams
  SET captain_player_id = p_captain_player_id,
      captain_user_id = v_cap_user_id,
      vice_captain_player_id = p_vice_captain_player_id
  WHERE id = v_tt.id
  RETURNING * INTO v_tt;

  -- Grant captain role on tournament_user_roles if the player has a linked user account
  IF v_cap_user_id IS NOT NULL THEN
    SELECT id INTO v_cap_role_id FROM public.roles WHERE code = 'captain';
    IF v_cap_role_id IS NOT NULL THEN
      INSERT INTO public.tournament_user_roles (tournament_id, user_id, role_id, assigned_by)
      VALUES (v_tt.tournament_id, v_cap_user_id, v_cap_role_id, v_actor)
      ON CONFLICT (tournament_id, user_id, role_id) DO NOTHING;
    END IF;
  END IF;

  PERFORM public.write_audit_log(
    'team.leadership_updated',
    'tournament_teams',
    v_tt.id,
    v_tt.tournament_id,
    NULL,
    jsonb_build_object(
      'captain_player_id', p_captain_player_id,
      'captain_user_id', v_cap_user_id,
      'vice_captain_player_id', p_vice_captain_player_id
    ),
    '{}'::jsonb,
    v_actor
  );

  RETURN v_tt;
END;
$$;

-- Atomic RPC: register_team_for_tournament (registers team + initializes purse ledger atomically)
CREATE OR REPLACE FUNCTION public.register_team_for_tournament(
  p_tournament_id       UUID,
  p_team_id             UUID,
  p_initial_purse_paise BIGINT,
  p_min_squad_size      INTEGER DEFAULT 11,
  p_max_squad_size      INTEGER DEFAULT 18
)
RETURNS public.tournament_teams
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_tt public.tournament_teams%ROWTYPE;
BEGIN
  IF NOT public.is_tournament_admin(p_tournament_id, v_actor) THEN
    RAISE EXCEPTION 'Unauthorized: admin access required to register teams.'
      USING ERRCODE = '42501';
  END IF;

  IF p_initial_purse_paise < 0 THEN
    RAISE EXCEPTION 'Initial purse cannot be negative.';
  END IF;

  IF p_min_squad_size < 1 OR p_max_squad_size < p_min_squad_size THEN
    RAISE EXCEPTION 'Invalid squad bounds (min %, max %).', p_min_squad_size, p_max_squad_size;
  END IF;

  INSERT INTO public.tournament_teams (
    tournament_id,
    team_id,
    initial_purse_paise,
    remaining_purse_paise,
    spent_purse_paise,
    min_squad_size,
    max_squad_size,
    is_active
  ) VALUES (
    p_tournament_id,
    p_team_id,
    p_initial_purse_paise,
    p_initial_purse_paise,
    0,
    p_min_squad_size,
    p_max_squad_size,
    TRUE
  )
  RETURNING * INTO v_tt;

  IF p_initial_purse_paise > 0 THEN
    INSERT INTO public.purse_transactions (
      tournament_id,
      tournament_team_id,
      transaction_type,
      amount_delta_paise,
      balance_after_paise,
      reference_note,
      created_by
    ) VALUES (
      p_tournament_id,
      v_tt.id,
      'initial_allocation',
      p_initial_purse_paise,
      p_initial_purse_paise,
      'Initial tournament purse allocation upon team registration',
      v_actor
    );
  END IF;

  PERFORM public.write_audit_log(
    'team.registered_for_tournament',
    'tournament_teams',
    v_tt.id,
    p_tournament_id,
    NULL,
    jsonb_build_object(
      'team_id', p_team_id,
      'initial_purse_paise', p_initial_purse_paise,
      'min_squad_size', p_min_squad_size,
      'max_squad_size', p_max_squad_size
    ),
    '{}'::jsonb,
    v_actor
  );

  RETURN v_tt;
END;
$$;

-- Atomic RPC: configure_auction_session (creates or updates session + settings)
CREATE OR REPLACE FUNCTION public.upsert_auction_configuration(
  p_auction_session_id        UUID,
  p_tournament_id             UUID,
  p_name                      TEXT,
  p_description               TEXT,
  p_scheduled_start_at        TIMESTAMPTZ,
  p_initial_purse_paise       BIGINT,
  p_fixed_bid_increment_paise BIGINT,
  p_min_squad_size            INTEGER,
  p_max_squad_size            INTEGER,
  p_timer_seconds             INTEGER,
  p_anti_snipe_extend_seconds INTEGER,
  p_participating_team_ids    UUID[]
)
RETURNS public.auction_sessions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_session public.auction_sessions%ROWTYPE;
  v_team_id UUID;
BEGIN
  IF NOT public.is_tournament_admin(p_tournament_id, v_actor) THEN
    RAISE EXCEPTION 'Unauthorized: admin access required to configure auctions.'
      USING ERRCODE = '42501';
  END IF;

  IF p_fixed_bid_increment_paise <= 0 THEN
    RAISE EXCEPTION 'Fixed bid increment must be positive.';
  END IF;

  IF p_max_squad_size < p_min_squad_size THEN
    RAISE EXCEPTION 'Max squad size must be >= min squad size.';
  END IF;

  -- Verify all participating teams belong to this tournament
  IF p_participating_team_ids IS NOT NULL THEN
    FOREACH v_team_id IN ARRAY p_participating_team_ids LOOP
      IF NOT EXISTS (
        SELECT 1 FROM public.tournament_teams
        WHERE id = v_team_id AND tournament_id = p_tournament_id
      ) THEN
        RAISE EXCEPTION 'Participating team % does not belong to tournament %.', v_team_id, p_tournament_id;
      END IF;
    END LOOP;
  END IF;

  IF p_auction_session_id IS NULL THEN
    INSERT INTO public.auction_sessions (
      tournament_id, name, description, status, scheduled_start_at, created_by
    ) VALUES (
      p_tournament_id, p_name, p_description, 'scheduled', p_scheduled_start_at, v_actor
    )
    RETURNING * INTO v_session;
  ELSE
    UPDATE public.auction_sessions
    SET name = p_name,
        description = p_description,
        scheduled_start_at = p_scheduled_start_at
    WHERE id = p_auction_session_id AND tournament_id = p_tournament_id
    RETURNING * INTO v_session;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Auction session % not found in tournament %.', p_auction_session_id, p_tournament_id;
    END IF;
  END IF;

  INSERT INTO public.auction_settings (
    auction_session_id,
    initial_purse_paise,
    fixed_bid_increment_paise,
    min_squad_size,
    max_squad_size,
    timer_seconds,
    anti_snipe_extend_seconds,
    participating_team_ids,
    updated_by
  ) VALUES (
    v_session.id,
    p_initial_purse_paise,
    p_fixed_bid_increment_paise,
    p_min_squad_size,
    p_max_squad_size,
    p_timer_seconds,
    COALESCE(p_anti_snipe_extend_seconds, 10),
    COALESCE(p_participating_team_ids, '{}'::uuid[]),
    v_actor
  )
  ON CONFLICT (auction_session_id) DO UPDATE
    SET initial_purse_paise = EXCLUDED.initial_purse_paise,
        fixed_bid_increment_paise = EXCLUDED.fixed_bid_increment_paise,
        min_squad_size = EXCLUDED.min_squad_size,
        max_squad_size = EXCLUDED.max_squad_size,
        timer_seconds = EXCLUDED.timer_seconds,
        anti_snipe_extend_seconds = EXCLUDED.anti_snipe_extend_seconds,
        participating_team_ids = EXCLUDED.participating_team_ids,
        updated_by = v_actor,
        updated_at = timezone('utc', now());

  PERFORM public.write_audit_log(
    'auction.configured',
    'auction_sessions',
    v_session.id,
    p_tournament_id,
    NULL,
    jsonb_build_object(
      'name', p_name,
      'initial_purse_paise', p_initial_purse_paise,
      'fixed_bid_increment_paise', p_fixed_bid_increment_paise,
      'timer_seconds', p_timer_seconds,
      'team_count', COALESCE(array_length(p_participating_team_ids, 1), 0)
    ),
    '{}'::jsonb,
    v_actor
  );

  RETURN v_session;
END;
$$;
