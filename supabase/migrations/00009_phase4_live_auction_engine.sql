-- ============================================================================
-- Migration 00009: Phase 4 Complete Live Player Auction Engine
-- Adds:
--   - auction_events immutable timeline table (RLS + Realtime)
--   - paused_remaining_seconds on auction_players for accurate pause/resume timers
--   - reserve_min_purse_for_squad defaulted TRUE & enforced on bid + sold
--   - atomic row-locked place_auction_bid, control_auction_session, finalize_auction_lot
-- ============================================================================

-- 1. Pause/resume timer column
ALTER TABLE public.auction_players
  ADD COLUMN IF NOT EXISTS paused_remaining_seconds INTEGER;

ALTER TABLE public.auction_settings
  ALTER COLUMN reserve_min_purse_for_squad SET DEFAULT TRUE;

UPDATE public.auction_settings
  SET reserve_min_purse_for_squad = TRUE
  WHERE reserve_min_purse_for_squad = FALSE;

-- 2. Immutable auction_events table
CREATE TABLE IF NOT EXISTS public.auction_events (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auction_session_id UUID NOT NULL REFERENCES public.auction_sessions(id) ON DELETE CASCADE,
  tournament_id      UUID NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  auction_player_id  UUID REFERENCES public.auction_players(id) ON DELETE SET NULL,
  tournament_team_id UUID REFERENCES public.tournament_teams(id) ON DELETE SET NULL,
  event_type         TEXT NOT NULL,
  summary            TEXT NOT NULL,
  payload            JSONB NOT NULL DEFAULT '{}'::jsonb,
  actor_user_id      UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_ae_session_time
  ON public.auction_events(auction_session_id, created_at DESC);

CREATE TRIGGER trg_auction_events_immutable
  BEFORE UPDATE OR DELETE ON public.auction_events
  FOR EACH ROW EXECUTE FUNCTION public.prevent_mutation();

ALTER TABLE public.auction_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ae_select_visible ON public.auction_events;
CREATE POLICY ae_select_visible ON public.auction_events
  FOR SELECT USING (public.can_view_tournament(tournament_id));

-- Add auction_events to supabase_realtime publication if present
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'auction_events'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.auction_events;
    END IF;
  END IF;
END $$;

-- 3. Upgraded control_auction_session (saves & restores remaining lot timer on pause/resume)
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
      SET status = 'live', started_at = timezone('utc', now()), paused_at = NULL
      WHERE id = p_session_id
      RETURNING * INTO v_session;

    WHEN 'pause' THEN
      IF v_session.status <> 'live' THEN
        RAISE EXCEPTION 'Only a live auction can be paused.';
      END IF;
      IF v_session.current_lot_player_id IS NOT NULL THEN
        SELECT GREATEST(5, CEIL(EXTRACT(EPOCH FROM (lot_ends_at - timezone('utc', now())))))
          INTO v_rem_secs
        FROM public.auction_players
        WHERE id = v_session.current_lot_player_id;

        UPDATE public.auction_players
        SET paused_remaining_seconds = COALESCE(v_rem_secs, 15)
        WHERE id = v_session.current_lot_player_id;
      END IF;
      UPDATE public.auction_sessions
      SET status = 'paused', paused_at = timezone('utc', now())
      WHERE id = p_session_id
      RETURNING * INTO v_session;

    WHEN 'resume' THEN
      IF v_session.status <> 'paused' THEN
        RAISE EXCEPTION 'Only a paused auction can be resumed.';
      END IF;
      IF v_session.current_lot_player_id IS NOT NULL THEN
        UPDATE public.auction_players
        SET lot_ends_at = timezone('utc', now()) + make_interval(secs => COALESCE(paused_remaining_seconds, 20)),
            paused_remaining_seconds = NULL
        WHERE id = v_session.current_lot_player_id;
      END IF;
      UPDATE public.auction_sessions
      SET status = 'live', paused_at = NULL
      WHERE id = p_session_id
      RETURNING * INTO v_session;

    WHEN 'complete' THEN
      IF v_session.status NOT IN ('live', 'paused', 'scheduled') THEN
        RAISE EXCEPTION 'Cannot complete auction from status %.', v_session.status;
      END IF;
      UPDATE public.auction_sessions
      SET status = 'completed', completed_at = timezone('utc', now()), current_lot_player_id = NULL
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
    jsonb_build_object('status', v_session.status),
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

-- 4. Upgraded place_auction_bid (adds min-squad reserve protection + auction_events)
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

  IF v_lot.lot_ends_at IS NOT NULL AND timezone('utc', now()) > v_lot.lot_ends_at THEN
    RAISE EXCEPTION 'Bidding rejected: auction lot timer has expired.';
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
    RAISE EXCEPTION 'Concurrent bid conflict: expected sequence %, current sequence is %. Please retry.',
      p_expected_sequence, v_lot.bid_sequence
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

  v_new_lot_ends_at := v_lot.lot_ends_at;
  IF v_settings.anti_snipe_extend_seconds > 0 THEN
    v_new_lot_ends_at := GREATEST(
      COALESCE(v_lot.lot_ends_at, timezone('utc', now())),
      timezone('utc', now()) + make_interval(secs => v_settings.anti_snipe_extend_seconds)
    );
  END IF;

  UPDATE public.auction_players
  SET current_highest_bid_paise = p_amount_paise,
      current_highest_team_id = v_team.id,
      bid_sequence = v_next_seq,
      lot_ends_at = v_new_lot_ends_at
  WHERE id = v_lot.id;

  SELECT t.name INTO v_team_name FROM public.teams t WHERE t.id = v_team.team_id;
  SELECT p.full_name INTO v_player_name FROM public.players p WHERE p.id = v_lot.player_id;

  INSERT INTO public.auction_events (
    auction_session_id, tournament_id, auction_player_id, tournament_team_id,
    event_type, summary, payload, actor_user_id
  ) VALUES (
    v_session.id, v_lot.tournament_id, v_lot.id, v_team.id,
    'bid_placed',
    format('%s bid ₹%s on %s', COALESCE(v_team_name, 'Team'), to_char(p_amount_paise / 100.0, 'FM999,999,990'), COALESCE(v_player_name, 'Player')),
    jsonb_build_object('bid_id', v_bid.id, 'bid_sequence', v_next_seq, 'amount_paise', p_amount_paise),
    v_actor
  );

  PERFORM public.write_audit_log(
    'auction.bid_placed',
    'auction_bids',
    v_bid.id,
    v_lot.tournament_id,
    jsonb_build_object('previous_bid_paise', v_lot.current_highest_bid_paise, 'previous_seq', v_lot.bid_sequence),
    jsonb_build_object('amount_paise', p_amount_paise, 'bid_sequence', v_next_seq, 'team_id', v_team.id),
    jsonb_build_object('auction_player_id', v_lot.id),
    v_actor
  );

  RETURN v_bid;
END;
$$;

-- 5. Upgraded finalize_auction_lot (logs auction_events + supports reserve check + cancel/withdrawn)
CREATE OR REPLACE FUNCTION public.finalize_auction_lot(
  p_auction_player_id  UUID,
  p_resolution         TEXT,
  p_manual_team_id     UUID DEFAULT NULL,
  p_manual_price_paise BIGINT DEFAULT NULL,
  p_reason             TEXT DEFAULT NULL
)
RETURNS public.auction_players
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_lot public.auction_players%ROWTYPE;
  v_session public.auction_sessions%ROWTYPE;
  v_settings public.auction_settings%ROWTYPE;
  v_team public.tournament_teams%ROWTYPE;
  v_winning_team_id UUID;
  v_winning_bid_id UUID;
  v_final_price BIGINT;
  v_result public.auction_results%ROWTYPE;
  v_prev_result public.auction_results%ROWTYPE;
  v_squad_count INTEGER;
  v_outcome public.auction_outcome;
  v_reg_status public.registration_status;
  v_player_name TEXT;
  v_team_name TEXT;
  v_slots_needed_after INTEGER;
  v_min_remaining_base BIGINT;
  v_required_reserve BIGINT;
BEGIN
  SELECT * INTO v_lot FROM public.auction_players WHERE id = p_auction_player_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Auction player lot % not found.', p_auction_player_id;
  END IF;

  SELECT * INTO v_session FROM public.auction_sessions WHERE id = v_lot.auction_session_id FOR UPDATE;

  IF NOT public.is_tournament_admin(v_session.tournament_id, v_actor) THEN
    RAISE EXCEPTION 'Unauthorized: admin access required to manage auction lots.'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_settings FROM public.auction_settings WHERE auction_session_id = v_session.id;
  SELECT full_name INTO v_player_name FROM public.players WHERE id = v_lot.player_id;

  IF p_resolution = 'start_bidding' THEN
    IF v_session.status <> 'live' THEN
      RAISE EXCEPTION 'Auction session must be live to start bidding on a lot.';
    END IF;
    IF v_lot.status NOT IN ('pending', 'unsold') THEN
      RAISE EXCEPTION 'Cannot start bidding for lot in status %.', v_lot.status;
    END IF;
    SELECT status INTO v_reg_status FROM public.tournament_registrations WHERE id = v_lot.registration_id;
    IF v_reg_status <> 'approved' THEN
      RAISE EXCEPTION 'Cannot open bidding: player registration is %.', v_reg_status;
    END IF;

    -- Close any previous bidding lot only if admin explicitly switched? No, enforce one active lot!
    IF v_session.current_lot_player_id IS NOT NULL AND v_session.current_lot_player_id <> v_lot.id THEN
      IF EXISTS (SELECT 1 FROM public.auction_players WHERE id = v_session.current_lot_player_id AND status = 'bidding') THEN
        RAISE EXCEPTION 'Finish or pause the currently active lot before opening the next player.';
      END IF;
    END IF;

    UPDATE public.auction_players
    SET status = 'bidding',
        lot_started_at = timezone('utc', now()),
        lot_ends_at = timezone('utc', now()) + make_interval(secs => COALESCE(v_settings.timer_seconds, 30)),
        paused_remaining_seconds = NULL
    WHERE id = v_lot.id
    RETURNING * INTO v_lot;

    UPDATE public.auction_sessions SET current_lot_player_id = v_lot.id WHERE id = v_session.id;

    INSERT INTO public.auction_events (
      auction_session_id, tournament_id, auction_player_id, event_type, summary, payload, actor_user_id
    ) VALUES (
      v_session.id, v_lot.tournament_id, v_lot.id, 'lot_started',
      format('Lot #%s opened for %s', v_lot.lot_number, COALESCE(v_player_name, 'Player')),
      jsonb_build_object('base_price_paise', v_lot.base_price_paise),
      v_actor
    );

  ELSIF p_resolution IN ('sold', 'manual_sold') THEN
    IF p_resolution = 'sold' THEN
      IF v_lot.status <> 'bidding' THEN
        RAISE EXCEPTION 'Only an active bidding lot can be marked sold.';
      END IF;
      IF v_lot.current_highest_team_id IS NULL OR v_lot.current_highest_bid_paise IS NULL THEN
        RAISE EXCEPTION 'Cannot mark player sold with no bids placed.';
      END IF;
      v_winning_team_id := v_lot.current_highest_team_id;
      v_final_price := v_lot.current_highest_bid_paise;
      SELECT id INTO v_winning_bid_id
      FROM public.auction_bids
      WHERE auction_player_id = v_lot.id AND bid_sequence = v_lot.bid_sequence;
      v_outcome := 'sold';
    ELSE
      IF NOT COALESCE(v_settings.allow_manual_resolution, TRUE) THEN
        RAISE EXCEPTION 'Manual resolution is disabled for this auction session.';
      END IF;
      IF p_manual_team_id IS NULL OR p_manual_price_paise IS NULL OR p_manual_price_paise < 0 THEN
        RAISE EXCEPTION 'Manual sold requires valid team ID and non-negative price in paise.';
      END IF;
      v_winning_team_id := p_manual_team_id;
      v_final_price := p_manual_price_paise;
      v_winning_bid_id := NULL;
      v_outcome := 'manual_sold';
    END IF;

    SELECT * INTO v_team FROM public.tournament_teams WHERE id = v_winning_team_id FOR UPDATE;
    IF NOT FOUND OR v_team.tournament_id <> v_lot.tournament_id THEN
      RAISE EXCEPTION 'Winning team does not belong to this tournament.';
    END IF;

    SELECT COUNT(*) INTO v_squad_count
    FROM public.team_members WHERE tournament_team_id = v_team.id AND is_active = TRUE;

    IF v_squad_count >= LEAST(v_team.max_squad_size, COALESCE(v_settings.max_squad_size, 999)) THEN
      RAISE EXCEPTION 'Winning team has already reached maximum squad size.';
    END IF;

    IF v_final_price > v_team.remaining_purse_paise THEN
      RAISE EXCEPTION 'Winning team has insufficient purse (% paise available, % required).',
        v_team.remaining_purse_paise, v_final_price;
    END IF;

    IF COALESCE(v_settings.reserve_min_purse_for_squad, TRUE) AND p_resolution = 'sold' THEN
      v_slots_needed_after := GREATEST(0, LEAST(v_team.min_squad_size, v_settings.min_squad_size) - v_squad_count - 1);
      IF v_slots_needed_after > 0 THEN
        SELECT COALESCE(MIN(base_price_paise), 0) INTO v_min_remaining_base
        FROM public.auction_players
        WHERE auction_session_id = v_session.id AND status IN ('pending', 'unsold') AND id <> v_lot.id;
        v_required_reserve := v_slots_needed_after * v_min_remaining_base;
        IF v_final_price > (v_team.remaining_purse_paise - v_required_reserve) THEN
          RAISE EXCEPTION 'Winning sale violates minimum squad reserve (% paise must remain).', v_required_reserve;
        END IF;
      END IF;
    END IF;

    UPDATE public.auction_results SET is_active_result = FALSE
    WHERE auction_player_id = v_lot.id AND is_active_result = TRUE;

    INSERT INTO public.auction_results (
      auction_session_id, auction_player_id, tournament_id, player_id,
      winning_team_id, winning_bid_id, outcome, final_price_paise,
      is_active_result, resolution_reason, resolved_by
    ) VALUES (
      v_session.id, v_lot.id, v_lot.tournament_id, v_lot.player_id,
      v_winning_team_id, v_winning_bid_id, v_outcome, v_final_price,
      TRUE, p_reason, v_actor
    )
    RETURNING * INTO v_result;

    -- Deduct purse ONLY upon committed winning purchase!
    UPDATE public.tournament_teams
    SET remaining_purse_paise = remaining_purse_paise - v_final_price,
        spent_purse_paise = spent_purse_paise + v_final_price
    WHERE id = v_team.id
    RETURNING * INTO v_team;

    IF v_final_price > 0 THEN
      INSERT INTO public.purse_transactions (
        tournament_id, tournament_team_id, auction_result_id, player_id,
        transaction_type, amount_delta_paise, balance_after_paise, reference_note, created_by
      ) VALUES (
        v_lot.tournament_id, v_team.id, v_result.id, v_lot.player_id,
        'player_purchase', -v_final_price, v_team.remaining_purse_paise,
        COALESCE(NULLIF(btrim(p_reason), ''), 'Auction winning purchase (Lot #' || v_lot.lot_number || ')'),
        v_actor
      );
    END IF;

    INSERT INTO public.team_members (
      tournament_id, tournament_team_id, player_id, registration_id,
      squad_role, acquired_price_paise, acquired_via, is_active
    ) VALUES (
      v_lot.tournament_id, v_team.id, v_lot.player_id, v_lot.registration_id,
      'player', v_final_price,
      CASE WHEN v_outcome = 'manual_sold' THEN 'manual_auction' ELSE 'auction' END,
      TRUE
    );

    UPDATE public.auction_players
    SET status = 'sold',
        current_highest_bid_paise = v_final_price,
        current_highest_team_id = v_team.id,
        lot_ends_at = timezone('utc', now()),
        paused_remaining_seconds = NULL
    WHERE id = v_lot.id
    RETURNING * INTO v_lot;

    IF v_session.current_lot_player_id = v_lot.id THEN
      UPDATE public.auction_sessions SET current_lot_player_id = NULL WHERE id = v_session.id;
    END IF;

    SELECT t.name INTO v_team_name FROM public.teams t WHERE t.id = v_team.team_id;
    INSERT INTO public.auction_events (
      auction_session_id, tournament_id, auction_player_id, tournament_team_id,
      event_type, summary, payload, actor_user_id
    ) VALUES (
      v_session.id, v_lot.tournament_id, v_lot.id, v_team.id,
      'lot_' || v_outcome::text,
      format('SOLD: %s to %s for ₹%s', COALESCE(v_player_name, 'Player'), COALESCE(v_team_name, 'Team'), to_char(v_final_price / 100.0, 'FM999,999,990')),
      jsonb_build_object('final_price_paise', v_final_price, 'result_id', v_result.id),
      v_actor
    );

  ELSIF p_resolution IN ('unsold', 'manual_unsold', 'withdrawn', 'cancel') THEN
    v_outcome := CASE p_resolution
      WHEN 'unsold' THEN 'unsold'::public.auction_outcome
      WHEN 'manual_unsold' THEN 'manual_unsold'::public.auction_outcome
      ELSE 'withdrawn'::public.auction_outcome
    END;

    UPDATE public.auction_results SET is_active_result = FALSE
    WHERE auction_player_id = v_lot.id AND is_active_result = TRUE;

    INSERT INTO public.auction_results (
      auction_session_id, auction_player_id, tournament_id, player_id,
      winning_team_id, winning_bid_id, outcome, final_price_paise,
      is_active_result, resolution_reason, resolved_by
    ) VALUES (
      v_session.id, v_lot.id, v_lot.tournament_id, v_lot.player_id,
      NULL, NULL, v_outcome, NULL, TRUE, p_reason, v_actor
    );

    UPDATE public.auction_players
    SET status = CASE WHEN p_resolution IN ('withdrawn', 'cancel') THEN 'withdrawn'::public.auction_player_status ELSE 'unsold'::public.auction_player_status END,
        lot_ends_at = timezone('utc', now()),
        paused_remaining_seconds = NULL
    WHERE id = v_lot.id
    RETURNING * INTO v_lot;

    IF v_session.current_lot_player_id = v_lot.id THEN
      UPDATE public.auction_sessions SET current_lot_player_id = NULL WHERE id = v_session.id;
    END IF;

    INSERT INTO public.auction_events (
      auction_session_id, tournament_id, auction_player_id,
      event_type, summary, payload, actor_user_id
    ) VALUES (
      v_session.id, v_lot.tournament_id, v_lot.id,
      'lot_' || v_outcome::text,
      format('%s: %s%s', upper(v_outcome::text), COALESCE(v_player_name, 'Player'),
        CASE WHEN p_reason IS NOT NULL AND btrim(p_reason) <> '' THEN ' — ' || p_reason ELSE '' END),
      jsonb_build_object('reason', p_reason),
      v_actor
    );

  ELSIF p_resolution = 'reopen' THEN
    SELECT * INTO v_prev_result
    FROM public.auction_results
    WHERE auction_player_id = v_lot.id AND is_active_result = TRUE
    FOR UPDATE;

    IF FOUND THEN
      IF v_prev_result.outcome IN ('sold', 'manual_sold') AND v_prev_result.winning_team_id IS NOT NULL THEN
        SELECT * INTO v_team FROM public.tournament_teams WHERE id = v_prev_result.winning_team_id FOR UPDATE;

        UPDATE public.tournament_teams
        SET remaining_purse_paise = remaining_purse_paise + COALESCE(v_prev_result.final_price_paise, 0),
            spent_purse_paise = GREATEST(0, spent_purse_paise - COALESCE(v_prev_result.final_price_paise, 0))
        WHERE id = v_team.id
        RETURNING * INTO v_team;

        IF COALESCE(v_prev_result.final_price_paise, 0) > 0 THEN
          INSERT INTO public.purse_transactions (
            tournament_id, tournament_team_id, auction_result_id, player_id,
            transaction_type, amount_delta_paise, balance_after_paise, reference_note, created_by
          ) VALUES (
            v_lot.tournament_id, v_team.id, v_prev_result.id, v_lot.player_id,
            'purchase_reversal', v_prev_result.final_price_paise, v_team.remaining_purse_paise,
            COALESCE(NULLIF(btrim(p_reason), ''), 'Lot reopened by admin — purchase reversed'),
            v_actor
          );
        END IF;

        DELETE FROM public.team_members
        WHERE tournament_id = v_lot.tournament_id
          AND player_id = v_lot.player_id
          AND tournament_team_id = v_team.id;
      END IF;

      UPDATE public.auction_results SET is_active_result = FALSE WHERE id = v_prev_result.id;
    END IF;

    UPDATE public.auction_players
    SET status = 'pending',
        current_highest_bid_paise = NULL,
        current_highest_team_id = NULL,
        lot_started_at = NULL,
        lot_ends_at = NULL,
        paused_remaining_seconds = NULL,
        reopened_count = reopened_count + 1
    WHERE id = v_lot.id
    RETURNING * INTO v_lot;

    INSERT INTO public.auction_events (
      auction_session_id, tournament_id, auction_player_id,
      event_type, summary, payload, actor_user_id
    ) VALUES (
      v_session.id, v_lot.tournament_id, v_lot.id, 'lot_reopened',
      format('Lot #%s (%s) reopened by admin', v_lot.lot_number, COALESCE(v_player_name, 'Player')),
      jsonb_build_object('reason', p_reason),
      v_actor
    );

  ELSE
    RAISE EXCEPTION 'Invalid auction lot resolution: %', p_resolution;
  END IF;

  PERFORM public.write_audit_log(
    'auction.lot_' || p_resolution,
    'auction_players',
    v_lot.id,
    v_lot.tournament_id,
    NULL,
    jsonb_build_object(
      'status', v_lot.status,
      'final_price_paise', v_lot.current_highest_bid_paise,
      'team_id', v_lot.current_highest_team_id,
      'reason', p_reason
    ),
    '{}'::jsonb,
    v_actor
  );

  RETURN v_lot;
END;
$$;
