-- ============================================================================
-- Migration 00016: 60-Second Server-Authoritative Auction Timer & Realtime Fix
-- - Changes default bid timer to 60 seconds (configurable per session)
-- - Safely migrates existing 30s configs to 60s without closing active lots
-- - Adds current_bid_ends_at & server_updated_at to auction_sessions
-- - Resets deadline to server time + timer_seconds (default 60s) on every valid bid
-- - Publishes all auction/purse/squad tables to supabase_realtime
-- - Returns latest bid amount in concurrent-conflict error messages
-- ============================================================================

-- 1. Authoritative session-level deadline & server timestamp columns
ALTER TABLE public.auction_sessions
  ADD COLUMN IF NOT EXISTS current_bid_ends_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS server_updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now());

-- Sync current_bid_ends_at from any currently active bidding lot without altering its deadline
UPDATE public.auction_sessions s
SET current_bid_ends_at = p.lot_ends_at,
    server_updated_at = timezone('utc', now())
FROM public.auction_players p
WHERE s.current_lot_player_id = p.id
  AND p.status = 'bidding'
  AND s.status = 'live'
  AND s.current_bid_ends_at IS NULL;

-- 2. Default bid timer -> 60 seconds
ALTER TABLE public.auction_settings
  ALTER COLUMN timer_seconds SET DEFAULT 60,
  ALTER COLUMN anti_snipe_extend_seconds SET DEFAULT 60;

-- Upgrade existing 30s default configs safely without touching active lot deadlines
UPDATE public.auction_settings
SET timer_seconds = 60,
    anti_snipe_extend_seconds = CASE WHEN anti_snipe_extend_seconds = 10 THEN 60 ELSE anti_snipe_extend_seconds END
WHERE timer_seconds = 30;

-- 3. Ensure ALL required live auction tables are published to supabase_realtime
DO $$
DECLARE
  v_table TEXT;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH v_table IN ARRAY ARRAY[
      'auction_sessions',
      'auction_players',
      'auction_bids',
      'auction_results',
      'auction_events',
      'tournament_teams',
      'team_members',
      'purse_transactions'
    ]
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

-- 4. Update control_auction_session to maintain current_bid_ends_at & server_updated_at
CREATE OR REPLACE FUNCTION public.control_auction_session(
  p_session_id UUID,
  p_action     TEXT
)
RETURNS public.auction_sessions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_session public.auction_sessions%ROWTYPE;
  v_actor UUID := auth.uid();
  v_rem_secs INTEGER;
  v_new_deadline TIMESTAMPTZ;
  v_now TIMESTAMPTZ := timezone('utc', now());
BEGIN
  SELECT * INTO v_session
  FROM public.auction_sessions
  WHERE id = p_session_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Auction session % not found.', p_session_id;
  END IF;

  IF NOT public.is_tournament_admin(v_session.tournament_id, v_actor) THEN
    RAISE EXCEPTION 'Unauthorized: admin access required to control auction.'
      USING ERRCODE = '42501';
  END IF;

  CASE p_action
    WHEN 'start' THEN
      IF v_session.status NOT IN ('draft', 'scheduled') THEN
        RAISE EXCEPTION 'Cannot start auction from status %.', v_session.status;
      END IF;
      UPDATE public.auction_sessions
      SET status = 'live',
          started_at = v_now,
          paused_at = NULL,
          server_updated_at = v_now
      WHERE id = p_session_id
      RETURNING * INTO v_session;

    WHEN 'pause' THEN
      IF v_session.status <> 'live' THEN
        RAISE EXCEPTION 'Only a live auction can be paused.';
      END IF;
      IF v_session.current_lot_player_id IS NOT NULL THEN
        SELECT GREATEST(0, CEIL(EXTRACT(EPOCH FROM (lot_ends_at - v_now))))::INTEGER
          INTO v_rem_secs
        FROM public.auction_players
        WHERE id = v_session.current_lot_player_id;

        UPDATE public.auction_players
        SET paused_remaining_seconds = COALESCE(v_rem_secs, 60)
        WHERE id = v_session.current_lot_player_id;
      END IF;
      UPDATE public.auction_sessions
      SET status = 'paused',
          paused_at = v_now,
          current_bid_ends_at = NULL,
          server_updated_at = v_now
      WHERE id = p_session_id
      RETURNING * INTO v_session;

    WHEN 'resume' THEN
      IF v_session.status <> 'paused' THEN
        RAISE EXCEPTION 'Only a paused auction can be resumed.';
      END IF;
      v_new_deadline := NULL;
      IF v_session.current_lot_player_id IS NOT NULL THEN
        SELECT v_now + make_interval(secs => GREATEST(1, COALESCE(paused_remaining_seconds, 60)))
          INTO v_new_deadline
        FROM public.auction_players
        WHERE id = v_session.current_lot_player_id;

        UPDATE public.auction_players
        SET lot_ends_at = v_new_deadline,
            paused_remaining_seconds = NULL
        WHERE id = v_session.current_lot_player_id;
      END IF;
      UPDATE public.auction_sessions
      SET status = 'live',
          paused_at = NULL,
          current_bid_ends_at = v_new_deadline,
          server_updated_at = v_now
      WHERE id = p_session_id
      RETURNING * INTO v_session;

    WHEN 'complete' THEN
      IF v_session.status NOT IN ('live', 'paused', 'scheduled') THEN
        RAISE EXCEPTION 'Cannot complete auction from status %.', v_session.status;
      END IF;
      UPDATE public.auction_sessions
      SET status = 'completed',
          completed_at = v_now,
          current_lot_player_id = NULL,
          current_bid_ends_at = NULL,
          server_updated_at = v_now
      WHERE id = p_session_id
      RETURNING * INTO v_session;

    ELSE
      RAISE EXCEPTION 'Invalid auction control action: %', p_action;
  END CASE;

  INSERT INTO public.auction_events (
    auction_session_id, tournament_id, auction_player_id, event_type, summary, payload, actor_user_id
  ) VALUES (
    v_session.id, v_session.tournament_id, v_session.current_lot_player_id,
    'session_' || p_action,
    'Auction session ' || p_action || 'ed',
    jsonb_build_object('status', v_session.status, 'current_bid_ends_at', v_session.current_bid_ends_at),
    v_actor
  );

  PERFORM public.write_audit_log(
    'auction.' || p_action,
    'auction_sessions',
    v_session.id,
    v_session.tournament_id,
    NULL,
    jsonb_build_object('status', v_session.status),
    '{}'::jsonb,
    v_actor
  );

  RETURN v_session;
END;
$$;

-- 5. Update place_auction_bid:
--    - Resets authoritative deadline to server now() + timer_seconds (default 60s) on every accepted bid
--    - Updates auction_sessions.current_bid_ends_at & server_updated_at in the same transaction
--    - Returns clear latest-bid info on concurrent bid conflicts
CREATE OR REPLACE FUNCTION public.place_auction_bid(
  p_auction_player_id  UUID,
  p_tournament_team_id UUID,
  p_amount_paise       BIGINT,
  p_expected_sequence  INTEGER DEFAULT NULL
)
RETURNS public.auction_bids
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_now TIMESTAMPTZ := timezone('utc', now());
  v_lot public.auction_players%ROWTYPE;
  v_session public.auction_sessions%ROWTYPE;
  v_settings public.auction_settings%ROWTYPE;
  v_team public.tournament_teams%ROWTYPE;
  v_reg_status public.registration_status;
  v_current_squad_count INTEGER;
  v_min_squad INTEGER;
  v_max_squad INTEGER;
  v_slots_needed_after INTEGER;
  v_min_remaining_base BIGINT;
  v_required_reserve BIGINT := 0;
  v_max_spendable BIGINT;
  v_min_required_bid BIGINT;
  v_next_seq INTEGER;
  v_is_opening BOOLEAN;
  v_bid public.auction_bids%ROWTYPE;
  v_duration_secs INTEGER;
  v_new_lot_ends_at TIMESTAMPTZ;
  v_team_name TEXT;
  v_player_name TEXT;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication required to place a bid.' USING ERRCODE = '42501';
  END IF;

  -- Deadlock-free lock order: auction_players -> auction_sessions -> tournament_teams
  SELECT * INTO v_lot
  FROM public.auction_players
  WHERE id = p_auction_player_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Auction player lot % not found.', p_auction_player_id;
  END IF;

  SELECT * INTO v_session
  FROM public.auction_sessions
  WHERE id = v_lot.auction_session_id
  FOR UPDATE;

  SELECT * INTO v_settings
  FROM public.auction_settings
  WHERE auction_session_id = v_session.id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Auction settings not configured for session %.', v_session.id;
  END IF;

  SELECT * INTO v_team
  FROM public.tournament_teams
  WHERE id = p_tournament_team_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tournament team % not found.', p_tournament_team_id;
  END IF;

  IF v_session.status <> 'live' THEN
    RAISE EXCEPTION 'Bidding rejected: auction session is % (must be live).', v_session.status;
  END IF;

  IF v_lot.status <> 'bidding' THEN
    RAISE EXCEPTION 'Bidding rejected: player lot status is % (must be bidding).', v_lot.status;
  END IF;

  IF v_lot.lot_ends_at IS NOT NULL AND v_now > v_lot.lot_ends_at THEN
    RAISE EXCEPTION 'Bidding rejected: auction lot timer has expired and is awaiting settlement.';
  END IF;

  IF NOT (v_team.captain_user_id = v_actor AND v_team.is_active = TRUE) THEN
    RAISE EXCEPTION 'Unauthorized: only the assigned captain of this team can place bids for it.'
      USING ERRCODE = '42501';
  END IF;

  IF v_team.tournament_id <> v_lot.tournament_id THEN
    RAISE EXCEPTION 'Bidding rejected: team does not belong to this tournament.';
  END IF;

  IF array_length(v_settings.participating_team_ids, 1) IS NOT NULL
     AND NOT (v_team.id = ANY(v_settings.participating_team_ids)) THEN
    RAISE EXCEPTION 'Bidding rejected: team is not enabled for this auction session.';
  END IF;

  SELECT status INTO v_reg_status
  FROM public.tournament_registrations
  WHERE id = v_lot.registration_id;

  IF v_reg_status <> 'approved' THEN
    RAISE EXCEPTION 'Bidding rejected: player registration is no longer approved (%).', v_reg_status;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.auction_results
    WHERE tournament_id = v_lot.tournament_id
      AND player_id = v_lot.player_id
      AND is_active_result = TRUE
      AND outcome IN ('sold', 'manual_sold')
  ) THEN
    RAISE EXCEPTION 'Bidding rejected: player has already been sold in this tournament.';
  END IF;

  IF p_expected_sequence IS NOT NULL AND p_expected_sequence <> v_lot.bid_sequence THEN
    RAISE EXCEPTION 'Another bid was accepted first (latest bid: ₹%, seq #%). Please bid again.',
      to_char(COALESCE(v_lot.current_highest_bid_paise, v_lot.base_price_paise) / 100.0, 'FM999,999,990'),
      v_lot.bid_sequence
      USING ERRCODE = '40001';
  END IF;

  IF v_lot.current_highest_team_id = v_team.id THEN
    RAISE EXCEPTION 'Bidding rejected: your team already holds the highest bid.';
  END IF;

  SELECT COUNT(*) INTO v_current_squad_count
  FROM public.team_members
  WHERE tournament_team_id = v_team.id AND is_active = TRUE;

  v_min_squad := LEAST(v_team.min_squad_size, v_settings.min_squad_size);
  v_max_squad := LEAST(v_team.max_squad_size, v_settings.max_squad_size);

  IF v_current_squad_count >= v_max_squad THEN
    RAISE EXCEPTION 'Bidding rejected: team has already reached maximum squad size (%).', v_max_squad;
  END IF;

  -- Fixed increment validation
  IF v_lot.current_highest_bid_paise IS NULL THEN
    v_is_opening := TRUE;
    v_min_required_bid := v_lot.base_price_paise;
    IF p_amount_paise < v_min_required_bid THEN
      RAISE EXCEPTION 'Opening bid (% paise) must meet or exceed base price (% paise).',
        p_amount_paise, v_min_required_bid;
    END IF;
  ELSE
    v_is_opening := FALSE;
    v_min_required_bid := v_lot.current_highest_bid_paise + v_settings.fixed_bid_increment_paise;
    IF p_amount_paise < v_min_required_bid THEN
      RAISE EXCEPTION 'Bid (% paise) must be at least current highest bid plus fixed increment (% paise).',
        p_amount_paise, v_min_required_bid;
    END IF;
  END IF;

  -- Overspending check
  IF p_amount_paise > v_team.remaining_purse_paise THEN
    RAISE EXCEPTION 'Insufficient purse: bid (% paise) exceeds remaining purse (% paise).',
      p_amount_paise, v_team.remaining_purse_paise;
  END IF;

  -- Required reserve for minimum squad completion
  IF v_settings.reserve_min_purse_for_squad THEN
    v_slots_needed_after := GREATEST(0, v_min_squad - v_current_squad_count - 1);
    IF v_slots_needed_after > 0 THEN
      SELECT COALESCE(MIN(base_price_paise), 0) INTO v_min_remaining_base
      FROM public.auction_players
      WHERE auction_session_id = v_session.id
        AND status IN ('pending', 'unsold')
        AND id <> v_lot.id;

      v_required_reserve := v_slots_needed_after * v_min_remaining_base;
      v_max_spendable := GREATEST(0, v_team.remaining_purse_paise - v_required_reserve);

      IF p_amount_paise > v_max_spendable THEN
        RAISE EXCEPTION 'Reserve violation: must reserve % paise for % remaining minimum squad slot(s). Max spendable bid is % paise.',
          v_required_reserve, v_slots_needed_after, v_max_spendable;
      END IF;
    END IF;
  END IF;

  v_next_seq := v_lot.bid_sequence + 1;

  INSERT INTO public.auction_bids (
    auction_session_id,
    auction_player_id,
    tournament_id,
    tournament_team_id,
    bidder_user_id,
    bid_sequence,
    amount_paise,
    increment_paise,
    is_opening_bid
  ) VALUES (
    v_session.id,
    v_lot.id,
    v_lot.tournament_id,
    v_team.id,
    v_actor,
    v_next_seq,
    p_amount_paise,
    v_settings.fixed_bid_increment_paise,
    v_is_opening
  )
  RETURNING * INTO v_bid;

  -- Server-authoritative deadline reset: timer_seconds (default 60s) from accepted bid time
  v_duration_secs := COALESCE(v_settings.timer_seconds, 60);
  v_new_lot_ends_at := v_now + make_interval(secs => v_duration_secs);

  UPDATE public.auction_players
  SET current_highest_bid_paise = p_amount_paise,
      current_highest_team_id = v_team.id,
      bid_sequence = v_next_seq,
      lot_ends_at = v_new_lot_ends_at
  WHERE id = v_lot.id;

  UPDATE public.auction_sessions
  SET current_bid_ends_at = v_new_lot_ends_at,
      server_updated_at = v_now
  WHERE id = v_session.id;

  SELECT t.name INTO v_team_name FROM public.teams t WHERE t.id = v_team.team_id;
  SELECT p.full_name INTO v_player_name FROM public.players p WHERE p.id = v_lot.player_id;

  INSERT INTO public.auction_events (
    auction_session_id, tournament_id, auction_player_id, event_type, summary, payload, actor_user_id
  ) VALUES (
    v_session.id,
    v_lot.tournament_id,
    v_lot.id,
    'bid_placed',
    format('%s bid ₹%s for %s (timer reset to %ss)', COALESCE(v_team_name, 'Team'),
      to_char(p_amount_paise / 100.0, 'FM999,999,990'), COALESCE(v_player_name, 'Player'), v_duration_secs),
    jsonb_build_object(
      'bid_id', v_bid.id,
      'team_id', v_team.id,
      'amount_paise', p_amount_paise,
      'sequence', v_next_seq,
      'lot_ends_at', v_new_lot_ends_at
    ),
    v_actor
  );

  RETURN v_bid;
END;
$$;

-- 6. Update upsert_auction_configuration default anti_snipe to 60s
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
  v_invalid_team_count INT;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF p_tournament_id IS NULL THEN
    RAISE EXCEPTION 'tournament_id is required.';
  END IF;

  IF NOT public.is_tournament_admin(p_tournament_id, v_actor) THEN
    RAISE EXCEPTION 'Unauthorized: admin access required for this tournament.'
      USING ERRCODE = '42501';
  END IF;

  IF p_max_squad_size < p_min_squad_size THEN
    RAISE EXCEPTION 'Max squad size (%) must be >= min squad size (%).', p_max_squad_size, p_min_squad_size;
  END IF;

  IF array_length(p_participating_team_ids, 1) IS NOT NULL THEN
    SELECT COUNT(*) INTO v_invalid_team_count
    FROM unnest(p_participating_team_ids) AS tid
    WHERE NOT EXISTS (
      SELECT 1 FROM public.tournament_teams tt
      WHERE tt.id = tid AND tt.tournament_id = p_tournament_id
    );
    IF v_invalid_team_count > 0 THEN
      RAISE EXCEPTION 'One or more selected teams do not belong to this tournament.';
    END IF;
  END IF;

  IF p_auction_session_id IS NULL THEN
    INSERT INTO public.auction_sessions (
      tournament_id, name, description, scheduled_start_at, status, created_by
    ) VALUES (
      p_tournament_id,
      COALESCE(NULLIF(btrim(p_name), ''), 'Tournament Auction'),
      NULLIF(btrim(p_description), ''),
      p_scheduled_start_at,
      'scheduled',
      v_actor
    )
    RETURNING * INTO v_session;
  ELSE
    SELECT * INTO v_session FROM public.auction_sessions WHERE id = p_auction_session_id FOR UPDATE;
    IF NOT FOUND OR v_session.tournament_id <> p_tournament_id THEN
      RAISE EXCEPTION 'Auction session not found in this tournament.';
    END IF;

    UPDATE public.auction_sessions
    SET name = COALESCE(NULLIF(btrim(p_name), ''), name),
        description = NULLIF(btrim(p_description), ''),
        scheduled_start_at = p_scheduled_start_at,
        server_updated_at = timezone('utc', now())
    WHERE id = p_auction_session_id
    RETURNING * INTO v_session;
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
    COALESCE(p_timer_seconds, 60),
    COALESCE(p_anti_snipe_extend_seconds, 60),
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
        updated_by = v_actor;

  PERFORM public.write_audit_log(
    'auction.config_saved',
    'auction_sessions',
    v_session.id,
    p_tournament_id,
    NULL,
    jsonb_build_object(
      'initial_purse_paise', p_initial_purse_paise,
      'fixed_bid_increment_paise', p_fixed_bid_increment_paise,
      'timer_seconds', COALESCE(p_timer_seconds, 60),
      'min_squad_size', p_min_squad_size,
      'max_squad_size', p_max_squad_size,
      'team_count', COALESCE(array_length(p_participating_team_ids, 1), 0)
    ),
    '{}'::jsonb,
    v_actor
  );

  RETURN v_session;
END;
$$;

-- 7. Trigger to keep auction_sessions.current_bid_ends_at & server_updated_at in sync
--    whenever finalize_auction_lot opens or resolves a lot (zero duplication of RPC logic!)
CREATE OR REPLACE FUNCTION public.sync_session_deadline_from_lot()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now TIMESTAMPTZ := timezone('utc', now());
BEGIN
  IF NEW.status = 'bidding' THEN
    UPDATE public.auction_sessions
    SET current_bid_ends_at = NEW.lot_ends_at,
        server_updated_at = v_now
    WHERE id = NEW.auction_session_id;
  ELSIF OLD.status = 'bidding' AND NEW.status IN ('sold', 'unsold', 'withdrawn', 'pending') THEN
    UPDATE public.auction_sessions
    SET current_bid_ends_at = NULL,
        server_updated_at = v_now
    WHERE id = NEW.auction_session_id
      AND current_lot_player_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_auction_players_sync_session_deadline ON public.auction_players;
CREATE TRIGGER trg_auction_players_sync_session_deadline
  AFTER UPDATE OF status, lot_ends_at ON public.auction_players
  FOR EACH ROW EXECUTE FUNCTION public.sync_session_deadline_from_lot();

NOTIFY pgrst, 'reload schema';
