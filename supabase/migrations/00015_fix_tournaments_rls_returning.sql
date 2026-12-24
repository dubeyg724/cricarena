-- ============================================================================
-- Migration 00015: Fix INSERT ... RETURNING RLS Snapshot Bug on tournaments & matches
-- Previously, tournaments_select_visible called can_view_tournament(id), which is a
-- STABLE SECURITY DEFINER query against public.tournaments itself. During
-- INSERT ... RETURNING *, the new row isn't visible yet in the function's
-- pre-command snapshot, causing even Super Admin inserts to fail with:
--   "new row violates row-level security policy for table tournaments"
-- Same safeguard applied to matches_select_visible for Super Admin inserts.
-- ============================================================================

DROP POLICY IF EXISTS tournaments_select_visible ON public.tournaments;
CREATE POLICY tournaments_select_visible ON public.tournaments
  FOR SELECT USING (
    is_published = TRUE
    OR public.is_super_admin()
    OR public.can_view_tournament(id)
  );

DROP POLICY IF EXISTS matches_select_visible ON public.matches;
CREATE POLICY matches_select_visible ON public.matches
  FOR SELECT USING (
    public.is_super_admin()
    OR (is_published = TRUE AND public.can_view_tournament(tournament_id))
    OR public.is_scorer_for_match(id)
  );

NOTIFY pgrst, 'reload schema';
