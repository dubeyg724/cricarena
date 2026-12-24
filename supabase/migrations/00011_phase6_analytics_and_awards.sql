-- ============================================================================
-- Migration 00011: Phase 6 Scorecard Verification & Tournament Recalc Helpers
-- Multi-Tournament Cricket Management Platform (CricArena)
-- ============================================================================

ALTER TABLE public.matches
  ADD COLUMN IF NOT EXISTS is_verified BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS verified_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;

-- Mark seeded completed matches verified for clean baseline
UPDATE public.matches
SET is_verified = TRUE, verified_at = COALESCE(completed_at, now())
WHERE status = 'completed' AND is_verified = FALSE;

-- RPC: verify_match_scorecard (marks match verified & recalculates all derived tables)
CREATE OR REPLACE FUNCTION public.verify_match_scorecard(p_match_id UUID)
RETURNS public.matches
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_match public.matches%ROWTYPE;
BEGIN
  SELECT * INTO v_match FROM public.matches WHERE id = p_match_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Match % not found.', p_match_id;
  END IF;
  IF NOT public.is_tournament_admin(v_match.tournament_id, v_actor) THEN
    RAISE EXCEPTION 'Unauthorized: admin access required to verify scorecard.'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.matches
  SET is_verified = TRUE,
      verified_by = v_actor,
      verified_at = timezone('utc', now())
  WHERE id = p_match_id
  RETURNING * INTO v_match;

  PERFORM public.recalculate_match_stats(p_match_id, TRUE);

  PERFORM public.write_audit_log(
    'match.scorecard_verified', 'matches', p_match_id, v_match.tournament_id,
    NULL, jsonb_build_object('is_verified', TRUE), '{}'::jsonb, v_actor
  );

  RETURN v_match;
END;
$$;

-- RPC: admin_recalculate_tournament (safe deterministic full rebuild)
CREATE OR REPLACE FUNCTION public.admin_recalculate_tournament(p_tournament_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_match_id UUID;
BEGIN
  IF NOT public.is_tournament_admin(p_tournament_id, v_actor) THEN
    RAISE EXCEPTION 'Unauthorized: admin access required.' USING ERRCODE = '42501';
  END IF;

  FOR v_match_id IN
    SELECT id FROM public.matches WHERE tournament_id = p_tournament_id ORDER BY match_number
  LOOP
    PERFORM public.recalculate_match_stats(v_match_id, FALSE);
  END LOOP;

  PERFORM public.recalculate_tournament_stats(p_tournament_id);
  PERFORM public.recalculate_tournament_points_table(p_tournament_id);

  PERFORM public.write_audit_log(
    'stats.tournament_recalculated', 'tournaments', p_tournament_id, p_tournament_id,
    NULL, jsonb_build_object('status', 'recalculated'), '{}'::jsonb, v_actor
  );
END;
$$;
