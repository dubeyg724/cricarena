-- ============================================================================
-- Migration 00018: Safe Super Admin Tournament Deletion
-- Fixes:
--   1. "Table audit_logs is immutable; UPDATE operations are prohibited."
--      (caused by fk_audit_logs_tournament ON DELETE SET NULL firing
--      trg_audit_logs_immutable during DELETE FROM public.tournaments)
--   2. Cascade/RESTRICT failures across auction_bids, purse_transactions,
--      auction_events, auction_results, auction_players, matches, and
--      tournament_teams when deleting a tournament that has auction or match data.
--   3. Preserves strict immutability for all normal UPDATE/DELETE queries;
--      only the transaction-local flag set inside delete_tournament_safely()
--      permits clearing audit_logs.tournament_id -> NULL and deleting rows
--      belonging strictly to that tournament.
-- ============================================================================

-- 1. Allow audit_logs.tournament_id -> NULL strictly during safe tournament delete
--    (preserves existing user anonymization behavior and blocks all other edits/deletes).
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

  IF TG_OP = 'UPDATE'
     AND current_setting('cricarena.deleting_tournament', true) = 'on'
     AND NEW.id = OLD.id
     AND NEW.actor_user_id IS NOT DISTINCT FROM OLD.actor_user_id
     AND NEW.entity_type = OLD.entity_type
     AND NEW.entity_id IS NOT DISTINCT FROM OLD.entity_id
     AND NEW.action = OLD.action
     AND NEW.old_values IS NOT DISTINCT FROM OLD.old_values
     AND NEW.new_values IS NOT DISTINCT FROM OLD.new_values
     AND NEW.metadata IS NOT DISTINCT FROM OLD.metadata
     AND NEW.ip_address IS NOT DISTINCT FROM OLD.ip_address
     AND NEW.created_at = OLD.created_at
     AND OLD.tournament_id::text = current_setting('cricarena.deleting_tournament_id', true)
     AND NEW.tournament_id IS NULL THEN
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

-- 2. Allow purse_transactions DELETE strictly for the tournament being deleted
--    inside delete_tournament_safely() (all other UPDATE/DELETE still blocked).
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

  IF TG_OP = 'DELETE'
     AND current_setting('cricarena.deleting_tournament', true) = 'on'
     AND OLD.tournament_id::text = current_setting('cricarena.deleting_tournament_id', true) THEN
    RETURN OLD;
  END IF;

  RAISE EXCEPTION 'Table % is immutable; % operations are prohibited.', TG_TABLE_NAME, TG_OP
    USING ERRCODE = '55000';
END;
$$;

DROP TRIGGER IF EXISTS trg_purse_transactions_immutable ON public.purse_transactions;
CREATE TRIGGER trg_purse_transactions_immutable
  BEFORE UPDATE OR DELETE ON public.purse_transactions
  FOR EACH ROW EXECUTE FUNCTION public.prevent_ledger_user_clear_only();

-- 3. Allow auction_bids / auction_events DELETE strictly for the tournament being
--    deleted inside delete_tournament_safely() (all UPDATEs & other DELETEs blocked).
CREATE OR REPLACE FUNCTION public.prevent_auction_row_mutation_for_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND current_setting('cricarena.deleting_tournament', true) = 'on'
     AND OLD.tournament_id::text = current_setting('cricarena.deleting_tournament_id', true) THEN
    RETURN OLD;
  END IF;

  RAISE EXCEPTION 'Table % is immutable; % operations are prohibited.', TG_TABLE_NAME, TG_OP
    USING ERRCODE = '55000';
END;
$$;

DROP TRIGGER IF EXISTS trg_auction_bids_immutable ON public.auction_bids;
CREATE TRIGGER trg_auction_bids_immutable
  BEFORE UPDATE OR DELETE ON public.auction_bids
  FOR EACH ROW EXECUTE FUNCTION public.prevent_auction_row_mutation_for_delete();

DROP TRIGGER IF EXISTS trg_auction_events_immutable ON public.auction_events;
CREATE TRIGGER trg_auction_events_immutable
  BEFORE UPDATE OR DELETE ON public.auction_events
  FOR EACH ROW EXECUTE FUNCTION public.prevent_auction_row_mutation_for_delete();

-- 4. Atomic Super Admin RPC: delete_tournament_safely(UUID)
CREATE OR REPLACE FUNCTION public.delete_tournament_safely(
  p_tournament_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_tournament public.tournaments%ROWTYPE;
  v_affected_players UUID[];
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF NOT public.is_super_admin(v_actor) THEN
    RAISE EXCEPTION 'Unauthorized: only Super Admin can delete tournaments.'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_tournament
  FROM public.tournaments
  WHERE id = p_tournament_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tournament not found.';
  END IF;

  -- Gather players whose career stats may need recalculation after deletion
  SELECT COALESCE(array_agg(DISTINCT pid), ARRAY[]::UUID[])
  INTO v_affected_players
  FROM (
    SELECT player_id AS pid FROM public.player_tournament_stats WHERE tournament_id = p_tournament_id
    UNION
    SELECT player_id AS pid FROM public.player_match_batting_stats WHERE tournament_id = p_tournament_id
    UNION
    SELECT player_id AS pid FROM public.player_match_bowling_stats WHERE tournament_id = p_tournament_id
    UNION
    SELECT player_id AS pid FROM public.player_match_fielding_stats WHERE tournament_id = p_tournament_id
  ) affected;

  -- Scope transaction-local immutability exemption strictly to this tournament
  PERFORM set_config('cricarena.deleting_tournament', 'on', TRUE);
  PERFORM set_config('cricarena.deleting_tournament_id', p_tournament_id::text, TRUE);

  -- Delete dependent rows in strict FK dependency order (avoiding ON DELETE RESTRICT)
  DELETE FROM public.purse_transactions WHERE tournament_id = p_tournament_id;
  DELETE FROM public.auction_events WHERE tournament_id = p_tournament_id;
  DELETE FROM public.auction_results WHERE tournament_id = p_tournament_id;
  DELETE FROM public.auction_bids WHERE tournament_id = p_tournament_id;

  UPDATE public.auction_sessions
  SET current_lot_player_id = NULL,
      current_bid_ends_at = NULL
  WHERE tournament_id = p_tournament_id;

  DELETE FROM public.auction_players WHERE tournament_id = p_tournament_id;

  DELETE FROM public.player_match_batting_stats WHERE tournament_id = p_tournament_id;
  DELETE FROM public.player_match_bowling_stats WHERE tournament_id = p_tournament_id;
  DELETE FROM public.player_match_fielding_stats WHERE tournament_id = p_tournament_id;

  -- Cascades match_innings, deliveries, delivery_extras, delivery_wickets, match_adjustments, match_events
  DELETE FROM public.matches WHERE tournament_id = p_tournament_id;

  DELETE FROM public.team_members WHERE tournament_id = p_tournament_id;
  DELETE FROM public.tournament_teams WHERE tournament_id = p_tournament_id;
  DELETE FROM public.tournament_registrations WHERE tournament_id = p_tournament_id;

  -- Preserve historical audit rows while detaching them from the deleted tournament
  UPDATE public.audit_logs
  SET tournament_id = NULL
  WHERE tournament_id = p_tournament_id;

  -- Cascades tournament_settings, auction_sessions, auction_settings, player_tournament_stats, tournament_points_table
  DELETE FROM public.tournaments WHERE id = p_tournament_id;

  -- Immediately clear transaction-local exemption flags
  PERFORM set_config('cricarena.deleting_tournament', 'off', TRUE);
  PERFORM set_config('cricarena.deleting_tournament_id', '', TRUE);

  -- Recalculate career stats for affected players so removed tournament stats don't linger
  IF COALESCE(array_length(v_affected_players, 1), 0) > 0 THEN
    PERFORM public.recalculate_player_career_stats(v_affected_players);
  END IF;

  -- Record non-PII deletion audit trail entry
  PERFORM public.write_audit_log(
    'tournament.deleted',
    'tournaments',
    p_tournament_id,
    NULL,
    jsonb_build_object(
      'name', v_tournament.name,
      'short_name', v_tournament.short_name,
      'slug', v_tournament.slug,
      'season_label', v_tournament.season_label
    ),
    NULL,
    '{}'::jsonb,
    v_actor
  );

  RETURN jsonb_build_object(
    'deleted_tournament_id', p_tournament_id,
    'affected_players', COALESCE(array_length(v_affected_players, 1), 0)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.delete_tournament_safely(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_tournament_safely(UUID) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
