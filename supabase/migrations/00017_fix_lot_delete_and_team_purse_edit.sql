-- ============================================================================
-- Migration 00017: Safe Auction Lot Removal & Admin Team Purse Adjustment
-- 1. remove_auction_pool_lot(UUID):
--    - Deletes the lot if it has no bids/results.
--    - Safely marks it 'withdrawn' if immutable bids/results already reference it,
--      preventing FK error: auction_bids_auction_player_id_fkey.
-- 2. adjust_team_purse(...):
--    - Lets Super Admin / Tournament Admin edit a team's remaining/initial purse
--      with an immutable manual_credit / manual_debit purse ledger entry.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.remove_auction_pool_lot(
  p_auction_player_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_lot public.auction_players%ROWTYPE;
  v_session public.auction_sessions%ROWTYPE;
  v_has_history BOOLEAN := FALSE;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_lot
  FROM public.auction_players
  WHERE id = p_auction_player_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Auction player lot not found.';
  END IF;

  SELECT * INTO v_session
  FROM public.auction_sessions
  WHERE id = v_lot.auction_session_id
  FOR UPDATE;

  IF NOT public.is_tournament_admin(v_session.tournament_id, v_actor) THEN
    RAISE EXCEPTION 'Unauthorized: admin access required to modify auction pool.'
      USING ERRCODE = '42501';
  END IF;

  IF v_lot.status = 'sold' THEN
    RAISE EXCEPTION 'Cannot remove a sold player lot. Reopen the lot first if needed.';
  END IF;

  IF v_lot.status = 'bidding' THEN
    RAISE EXCEPTION 'Cannot remove a lot while active bidding is running. Cancel or settle the lot first.';
  END IF;

  SELECT (
    EXISTS (SELECT 1 FROM public.auction_bids WHERE auction_player_id = v_lot.id)
    OR EXISTS (SELECT 1 FROM public.auction_results WHERE auction_player_id = v_lot.id)
  ) INTO v_has_history;

  IF v_session.current_lot_player_id = v_lot.id THEN
    UPDATE public.auction_sessions
    SET current_lot_player_id = NULL,
        current_bid_ends_at = NULL,
        server_updated_at = timezone('utc', now())
    WHERE id = v_session.id;
  END IF;

  IF v_has_history THEN
    UPDATE public.auction_players
    SET status = 'withdrawn',
        paused_remaining_seconds = NULL
    WHERE id = v_lot.id;

    INSERT INTO public.auction_events (
      auction_session_id, tournament_id, auction_player_id, event_type, summary, payload, actor_user_id
    ) VALUES (
      v_session.id,
      v_session.tournament_id,
      v_lot.id,
      'lot_withdrawn',
      format('Lot #%s withdrawn (bid history preserved)', v_lot.lot_number),
      jsonb_build_object('reason', 'Removed from pool with existing bids'),
      v_actor
    );

    RETURN jsonb_build_object('action', 'withdrawn');
  ELSE
    DELETE FROM public.auction_players WHERE id = v_lot.id;
    RETURN jsonb_build_object('action', 'deleted');
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.adjust_team_purse(
  p_tournament_team_id        UUID,
  p_new_remaining_purse_paise BIGINT,
  p_new_initial_purse_paise   BIGINT DEFAULT NULL,
  p_note                      TEXT DEFAULT NULL
)
RETURNS public.tournament_teams
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_team public.tournament_teams%ROWTYPE;
  v_delta BIGINT;
  v_initial BIGINT;
  v_note TEXT;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF p_new_remaining_purse_paise IS NULL OR p_new_remaining_purse_paise < 0 THEN
    RAISE EXCEPTION 'Remaining purse must be zero or positive.';
  END IF;

  SELECT * INTO v_team
  FROM public.tournament_teams
  WHERE id = p_tournament_team_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tournament team not found.';
  END IF;

  IF NOT public.is_tournament_admin(v_team.tournament_id, v_actor) THEN
    RAISE EXCEPTION 'Unauthorized: admin access required to edit team purse.'
      USING ERRCODE = '42501';
  END IF;

  v_delta := p_new_remaining_purse_paise - v_team.remaining_purse_paise;
  v_initial := COALESCE(
    p_new_initial_purse_paise,
    p_new_remaining_purse_paise + v_team.spent_purse_paise
  );

  IF v_initial < 0 THEN
    RAISE EXCEPTION 'Initial purse cannot be negative.';
  END IF;

  UPDATE public.tournament_teams
  SET remaining_purse_paise = p_new_remaining_purse_paise,
      initial_purse_paise = v_initial
  WHERE id = v_team.id
  RETURNING * INTO v_team;

  IF v_delta <> 0 THEN
    v_note := COALESCE(
      NULLIF(btrim(COALESCE(p_note, '')), ''),
      'Admin manual purse adjustment'
    );

    INSERT INTO public.purse_transactions (
      tournament_id,
      tournament_team_id,
      transaction_type,
      amount_delta_paise,
      balance_after_paise,
      reference_note,
      created_by
    ) VALUES (
      v_team.tournament_id,
      v_team.id,
      CASE WHEN v_delta > 0 THEN 'manual_credit'::public.purse_transaction_type ELSE 'manual_debit'::public.purse_transaction_type END,
      v_delta,
      p_new_remaining_purse_paise,
      v_note,
      v_actor
    );
  END IF;

  PERFORM public.write_audit_log(
    'team.purse_adjusted',
    'tournament_teams',
    v_team.id,
    v_team.tournament_id,
    jsonb_build_object('delta_paise', v_delta),
    jsonb_build_object(
      'initial_purse_paise', v_team.initial_purse_paise,
      'remaining_purse_paise', v_team.remaining_purse_paise
    ),
    '{}'::jsonb,
    v_actor
  );

  RETURN v_team;
END;
$$;

NOTIFY pgrst, 'reload schema';
