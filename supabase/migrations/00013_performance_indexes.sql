-- ============================================================================
-- Migration 00013: Targeted Performance Indexes
-- Based on verified query patterns in dashboard and player listing:
--   1. Live match counts on dashboard (matches filtered by active status)
--   2. Active player directory pagination ordered by created_at DESC
-- Existing indexes already cover:
--   - audit_logs(created_at DESC)
--   - tournaments(status)
--   - delivery_extras(delivery_id)
--   - delivery_wickets(dismissed_player_id, fielder_id)
--   - tournament_registrations(tournament_id, status) & (player_id)
-- ============================================================================

-- Fast partial index for live match counting & homepage live match lookup
CREATE INDEX IF NOT EXISTS idx_matches_live_status
  ON public.matches(started_at DESC)
  WHERE status IN ('live', 'innings_break', 'super_over');

-- Fast partial index for paginated active players directory
CREATE INDEX IF NOT EXISTS idx_players_active_created_at
  ON public.players(created_at DESC)
  WHERE is_active = TRUE;

-- Fast FK lookup for delivery_wickets by delivery_id when loading a match scorecard
CREATE INDEX IF NOT EXISTS idx_dw_delivery
  ON public.delivery_wickets(delivery_id);
