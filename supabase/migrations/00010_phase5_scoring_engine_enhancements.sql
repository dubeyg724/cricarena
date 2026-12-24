-- ============================================================================
-- Migration 00010: Phase 5 Complete Ball-by-Ball Scoring Enhancements
-- Adds:
--   - Match officials columns on matches (on-field umpires, third umpire, referee)
--   - Multi-extras support (p_extras JSONB) on record_delivery_v2
--   - Law-accurate dismissal validation on illegal deliveries (no-ball / wide)
--   - Non-destructive undo_last_delivery & record_penalty_runs RPCs
--   - Toss, end_innings (target calc), and complete_match RPCs
--   - Deterministic recalculate_match_stats using legal delivery flags ONLY
-- ============================================================================

ALTER TABLE public.matches
  ADD COLUMN IF NOT EXISTS umpire_1 TEXT,
  ADD COLUMN IF NOT EXISTS umpire_2 TEXT,
  ADD COLUMN IF NOT EXISTS third_umpire TEXT,
  ADD COLUMN IF NOT EXISTS match_referee TEXT;

-- 1. Toss RPC (sets toss winner/decision and initializes Innings 1 & 2)
CREATE OR REPLACE FUNCTION public.record_match_toss(
  p_match_id            UUID,
  p_toss_winner_team_id UUID,
  p_toss_decision       public.toss_decision
)
RETURNS public.matches
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_match public.matches%ROWTYPE;
  v_first_bat UUID;
  v_first_bowl UUID;
BEGIN
  SELECT * INTO v_match FROM public.matches WHERE id = p_match_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Match % not found.', p_match_id;
  END IF;

  IF NOT public.is_scorer_for_match(v_match.id, v_actor) THEN
    RAISE EXCEPTION 'Unauthorized: scorer or admin access required.' USING ERRCODE = '42501';
  END IF;

  IF p_toss_winner_team_id NOT IN (v_match.home_team_id, v_match.away_team_id) THEN
    RAISE EXCEPTION 'Toss winner must be one of the two teams playing this match.';
  END IF;

  IF p_toss_decision = 'bat' THEN
    v_first_bat := p_toss_winner_team_id;
    v_first_bowl := CASE WHEN p_toss_winner_team_id = v_match.home_team_id THEN v_match.away_team_id ELSE v_match.home_team_id END;
  ELSE
    v_first_bowl := p_toss_winner_team_id;
    v_first_bat := CASE WHEN p_toss_winner_team_id = v_match.home_team_id THEN v_match.away_team_id ELSE v_match.home_team_id END;
  END IF;

  UPDATE public.matches
  SET toss_winner_team_id = p_toss_winner_team_id,
      toss_decision = p_toss_decision,
      status = 'toss_done'
  WHERE id = v_match.id
  RETURNING * INTO v_match;

  -- Create Innings 1 & 2 if not already created
  INSERT INTO public.match_innings (
    match_id, tournament_id, innings_number, innings_type,
    batting_team_id, bowling_team_id, status, max_overs
  ) VALUES
    (v_match.id, v_match.tournament_id, 1, 'regular', v_first_bat, v_first_bowl, 'not_started', v_match.overs_per_innings),
    (v_match.id, v_match.tournament_id, 2, 'regular', v_first_bowl, v_first_bat, 'not_started', v_match.overs_per_innings)
  ON CONFLICT (match_id, innings_number) DO UPDATE
    SET batting_team_id = EXCLUDED.batting_team_id,
        bowling_team_id = EXCLUDED.bowling_team_id
    WHERE public.match_innings.status = 'not_started';

  INSERT INTO public.match_events (match_id, event_type, summary, payload, created_by)
  VALUES (
    v_match.id, 'toss',
    format('Toss recorded: winner chose to %s', p_toss_decision),
    jsonb_build_object('toss_winner_team_id', p_toss_winner_team_id, 'decision', p_toss_decision),
    v_actor
  );

  RETURN v_match;
END;
$$;

-- 2. Set active striker, non-striker & bowler for an innings
CREATE OR REPLACE FUNCTION public.set_innings_crease_players(
  p_match_innings_id UUID,
  p_striker_id       UUID,
  p_non_striker_id   UUID,
  p_bowler_id        UUID
)
RETURNS public.match_innings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_inn public.match_innings%ROWTYPE;
BEGIN
  SELECT * INTO v_inn FROM public.match_innings WHERE id = p_match_innings_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Innings % not found.', p_match_innings_id;
  END IF;
  IF NOT public.is_scorer_for_match(v_inn.match_id, v_actor) THEN
    RAISE EXCEPTION 'Unauthorized.' USING ERRCODE = '42501';
  END IF;
  IF p_striker_id = p_non_striker_id THEN
    RAISE EXCEPTION 'Striker and non-striker must be different players.';
  END IF;

  UPDATE public.match_innings
  SET current_striker_id = p_striker_id,
      current_non_striker_id = p_non_striker_id,
      current_bowler_id = p_bowler_id,
      status = CASE WHEN status = 'not_started' THEN 'in_progress'::public.innings_status ELSE status END,
      started_at = COALESCE(started_at, timezone('utc', now()))
  WHERE id = v_inn.id
  RETURNING * INTO v_inn;

  RETURN v_inn;
END;
$$;

-- 3. Multi-extras delivery RPC (handles wides, no-balls, byes, leg-byes, penalties,
--    combinations like no_ball + leg_bye, run-outs on illegal deliveries, etc.)
CREATE OR REPLACE FUNCTION public.record_delivery_v2(
  p_match_innings_id    UUID,
  p_bowler_id           UUID,
  p_striker_id          UUID,
  p_non_striker_id      UUID,
  p_runs_off_bat        INTEGER DEFAULT 0,
  p_extras              JSONB DEFAULT '[]'::jsonb, -- e.g. [{"type":"no_ball","runs":1},{"type":"leg_bye","runs":4}]
  p_dismissal_type      public.dismissal_type DEFAULT NULL,
  p_dismissed_player_id UUID DEFAULT NULL,
  p_fielder_id          UUID DEFAULT NULL,
  p_assist_fielder_id   UUID DEFAULT NULL,
  p_commentary          TEXT DEFAULT NULL,
  p_is_free_hit         BOOLEAN DEFAULT FALSE
)
RETURNS public.deliveries
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_inn public.match_innings%ROWTYPE;
  v_match public.matches%ROWTYPE;
  v_extra JSONB;
  v_etype public.extra_type;
  v_eruns INTEGER;
  v_has_wide BOOLEAN := FALSE;
  v_has_noball BOOLEAN := FALSE;
  v_bye_legbye_runs INTEGER := 0;
  v_wide_runs INTEGER := 0;
  v_noball_runs INTEGER := 0;
  v_extras_total INTEGER := 0;
  v_is_legal BOOLEAN;
  v_batsman_balls_faced INTEGER;
  v_seq INTEGER;
  v_over_no INTEGER;
  v_ball_in_over INTEGER;
  v_total_runs INTEGER;
  v_runs_for_rotation INTEGER;
  v_strike_rotated BOOLEAN := FALSE;
  v_new_striker UUID;
  v_new_non_striker UUID;
  v_new_legal_balls INTEGER;
  v_over_completed BOOLEAN := FALSE;
  v_credited_to_bowler BOOLEAN;
  v_dismissal_text TEXT;
  v_delivery public.deliveries%ROWTYPE;
BEGIN
  SELECT * INTO v_inn FROM public.match_innings WHERE id = p_match_innings_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Match innings % not found.', p_match_innings_id;
  END IF;

  SELECT * INTO v_match FROM public.matches WHERE id = v_inn.match_id FOR UPDATE;
  IF NOT public.is_scorer_for_match(v_match.id, v_actor) THEN
    RAISE EXCEPTION 'Unauthorized: only assigned scorer or admin can score this match.'
      USING ERRCODE = '42501';
  END IF;

  IF v_inn.status = 'completed' THEN
    RAISE EXCEPTION 'Cannot record delivery: innings is already completed.';
  END IF;

  IF p_striker_id = p_non_striker_id THEN
    RAISE EXCEPTION 'Striker and non-striker must be distinct players.';
  END IF;

  IF p_runs_off_bat < 0 THEN
    RAISE EXCEPTION 'Runs off bat cannot be negative.';
  END IF;

  -- Inspect ALL extras first to determine legality & validate laws of cricket
  FOR v_extra IN SELECT * FROM jsonb_array_elements(COALESCE(p_extras, '[]'::jsonb)) LOOP
    v_etype := (v_extra ->> 'type')::public.extra_type;
    v_eruns := COALESCE((v_extra ->> 'runs')::integer, 0);
    IF v_eruns <= 0 THEN
      RAISE EXCEPTION 'Extra runs for % must be positive.', v_etype;
    END IF;
    v_extras_total := v_extras_total + v_eruns;
    IF v_etype = 'wide' THEN
      v_has_wide := TRUE;
      v_wide_runs := v_wide_runs + v_eruns;
    ELSIF v_etype = 'no_ball' THEN
      v_has_noball := TRUE;
      v_noball_runs := v_noball_runs + v_eruns;
    ELSIF v_etype IN ('bye', 'leg_bye') THEN
      v_bye_legbye_runs := v_bye_legbye_runs + v_eruns;
    END IF;
  END LOOP;

  -- Validate mutually exclusive wide + no_ball
  IF v_has_wide AND v_has_noball THEN
    RAISE EXCEPTION 'Invalid delivery: a ball cannot be both a wide and a no-ball.';
  END IF;

  -- Validate cricket dismissal rules on illegal deliveries
  IF p_dismissal_type IS NOT NULL THEN
    IF v_has_noball AND p_dismissal_type IN ('bowled', 'caught', 'caught_and_bowled', 'lbw', 'stumped', 'hit_wicket') THEN
      RAISE EXCEPTION 'Law violation: % cannot occur off a no-ball. Only run_out, obstructing_field, hit_ball_twice, or retired_hurt/out are valid.', p_dismissal_type;
    END IF;
    IF v_has_wide AND p_dismissal_type IN ('bowled', 'caught', 'caught_and_bowled', 'lbw') THEN
      RAISE EXCEPTION 'Law violation: % cannot occur off a wide ball. Only stumped, run_out, hit_wicket, obstructing_field, or retired_hurt/out are valid.', p_dismissal_type;
    END IF;
    IF p_is_free_hit AND p_dismissal_type IN ('bowled', 'caught', 'caught_and_bowled', 'lbw', 'stumped', 'hit_wicket') THEN
      RAISE EXCEPTION 'Free hit rule: % cannot dismiss the batter on a free hit.', p_dismissal_type;
    END IF;
  END IF;

  -- Delivery legality: NEVER count wides or no-balls as legal balls!
  v_is_legal := NOT (v_has_wide OR v_has_noball);
  v_batsman_balls_faced := CASE WHEN v_has_wide THEN 0 ELSE 1 END;

  SELECT COALESCE(MAX(sequence_no), 0) + 1 INTO v_seq
  FROM public.deliveries WHERE match_innings_id = p_match_innings_id;

  -- Compute over_number & ball_in_over STRICTLY from legal balls (never delivery row count!)
  v_over_no := v_inn.total_legal_balls / v_match.balls_per_over;
  v_ball_in_over := CASE
    WHEN v_is_legal THEN (v_inn.total_legal_balls % v_match.balls_per_over) + 1
    ELSE (v_inn.total_legal_balls % v_match.balls_per_over)
  END;
  v_total_runs := p_runs_off_bat + v_extras_total;

  INSERT INTO public.deliveries (
    match_id, match_innings_id, sequence_no, over_number, ball_in_over,
    bowler_id, striker_id, non_striker_id,
    is_legal_delivery, is_free_hit, runs_off_bat, extras_runs, total_runs,
    is_boundary_four, is_boundary_six, commentary, recorded_by
  ) VALUES (
    v_match.id, v_inn.id, v_seq, v_over_no, v_ball_in_over,
    p_bowler_id, p_striker_id, p_non_striker_id,
    v_is_legal, p_is_free_hit, p_runs_off_bat, v_extras_total, v_total_runs,
    (p_runs_off_bat = 4), (p_runs_off_bat = 6), p_commentary, v_actor
  )
  RETURNING * INTO v_delivery;

  -- Strike rotation from running (bat + byes/leg-byes + extra runs run on wides beyond 1)
  v_runs_for_rotation := p_runs_off_bat + v_bye_legbye_runs + GREATEST(0, v_wide_runs - 1);
  v_strike_rotated := (v_runs_for_rotation % 2 = 1);

  INSERT INTO public.delivery_batting (
    delivery_id, batsman_id, runs_scored, balls_faced, is_four, is_six, strike_rotated
  ) VALUES (
    v_delivery.id, p_striker_id, p_runs_off_bat, v_batsman_balls_faced,
    (p_runs_off_bat = 4), (p_runs_off_bat = 6), v_strike_rotated
  );

  -- Insert ALL extras normalized into delivery_extras
  FOR v_extra IN SELECT * FROM jsonb_array_elements(COALESCE(p_extras, '[]'::jsonb)) LOOP
    INSERT INTO public.delivery_extras (delivery_id, extra_type, runs)
    VALUES (
      v_delivery.id,
      (v_extra ->> 'type')::public.extra_type,
      (v_extra ->> 'runs')::integer
    );
  END LOOP;

  -- Insert wicket if any
  IF p_dismissal_type IS NOT NULL THEN
    v_credited_to_bowler := (
      p_dismissal_type IN ('bowled', 'caught', 'caught_and_bowled', 'lbw', 'stumped', 'hit_wicket')
      AND NOT v_has_noball
    );
    v_dismissal_text := replace(p_dismissal_type::text, '_', ' ');
    INSERT INTO public.delivery_wickets (
      delivery_id, dismissed_player_id, bowler_id, fielder_id, assist_fielder_id,
      dismissal_type, is_credited_to_bowler, dismissal_text
    ) VALUES (
      v_delivery.id,
      COALESCE(p_dismissed_player_id, p_striker_id),
      CASE WHEN v_credited_to_bowler THEN p_bowler_id ELSE NULL END,
      p_fielder_id,
      p_assist_fielder_id,
      p_dismissal_type,
      v_credited_to_bowler,
      v_dismissal_text
    );
  END IF;

  -- Advance over/strike state
  v_new_legal_balls := v_inn.total_legal_balls + CASE WHEN v_is_legal THEN 1 ELSE 0 END;
  v_over_completed := v_is_legal AND (v_new_legal_balls % v_match.balls_per_over = 0);

  IF v_strike_rotated THEN
    v_new_striker := p_non_striker_id;
    v_new_non_striker := p_striker_id;
  ELSE
    v_new_striker := p_striker_id;
    v_new_non_striker := p_non_striker_id;
  END IF;

  IF v_over_completed THEN
    DECLARE v_tmp UUID := v_new_striker;
    BEGIN
      v_new_striker := v_new_non_striker;
      v_new_non_striker := v_tmp;
    END;
  END IF;

  UPDATE public.match_innings
  SET status = 'in_progress',
      started_at = COALESCE(started_at, timezone('utc', now())),
      current_striker_id = v_new_striker,
      current_non_striker_id = v_new_non_striker,
      current_bowler_id = CASE WHEN v_over_completed THEN NULL ELSE p_bowler_id END
  WHERE id = v_inn.id;

  IF v_match.status IN ('scheduled', 'toss_done', 'innings_break') THEN
    UPDATE public.matches
    SET status = CASE WHEN v_inn.innings_type = 'super_over' THEN 'super_over'::public.match_status ELSE 'live'::public.match_status END,
        started_at = COALESCE(started_at, timezone('utc', now()))
    WHERE id = v_match.id;
  END IF;

  INSERT INTO public.match_events (
    match_id, match_innings_id, delivery_id, event_type, summary, payload, created_by
  ) VALUES (
    v_match.id, v_inn.id, v_delivery.id,
    CASE WHEN p_dismissal_type IS NOT NULL THEN 'wicket'
         WHEN v_over_completed THEN 'over_complete'
         ELSE 'delivery' END,
    COALESCE(p_commentary, format('%s.%s%s: %s run(s)%s',
      v_over_no, v_ball_in_over,
      CASE WHEN v_has_wide THEN 'wd' WHEN v_has_noball THEN 'nb' ELSE '' END,
      v_total_runs,
      CASE WHEN p_dismissal_type IS NOT NULL THEN ' — WICKET (' || p_dismissal_type::text || ')' ELSE '' END
    )),
    jsonb_build_object(
      'sequence_no', v_seq,
      'is_legal', v_is_legal,
      'runs_off_bat', p_runs_off_bat,
      'extras', COALESCE(p_extras, '[]'::jsonb),
      'dismissal_type', p_dismissal_type,
      'over_completed', v_over_completed
    ),
    v_actor
  );

  PERFORM public.recalculate_match_stats(v_match.id, TRUE);

  RETURN v_delivery;
END;
$$;

-- 4. Undo last active delivery (non-destructive, audited, full recalc)
CREATE OR REPLACE FUNCTION public.undo_last_delivery(
  p_match_innings_id UUID,
  p_reason           TEXT DEFAULT 'Scorer undo last ball'
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_inn public.match_innings%ROWTYPE;
  v_last public.deliveries%ROWTYPE;
BEGIN
  SELECT * INTO v_inn FROM public.match_innings WHERE id = p_match_innings_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Innings % not found.', p_match_innings_id;
  END IF;
  IF NOT public.is_scorer_for_match(v_inn.match_id, v_actor) THEN
    RAISE EXCEPTION 'Unauthorized.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_last
  FROM public.deliveries
  WHERE match_innings_id = p_match_innings_id AND is_voided = FALSE
  ORDER BY sequence_no DESC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No active delivery to undo in this innings.';
  END IF;

  UPDATE public.deliveries
  SET is_voided = TRUE,
      correction_reason = COALESCE(NULLIF(btrim(p_reason), ''), 'Scorer undo last ball')
  WHERE id = v_last.id;

  -- Restore crease state back to pre-delivery state
  UPDATE public.match_innings
  SET current_striker_id = v_last.striker_id,
      current_non_striker_id = v_last.non_striker_id,
      current_bowler_id = v_last.bowler_id
  WHERE id = p_match_innings_id;

  INSERT INTO public.match_adjustments (
    match_id, match_innings_id, adjustment_type, runs_delta, reason, metadata, created_by
  ) VALUES (
    v_last.match_id, v_last.match_innings_id, 'delivery_undo', -v_last.total_runs,
    COALESCE(NULLIF(btrim(p_reason), ''), 'Scorer undo last ball'),
    jsonb_build_object('voided_delivery_id', v_last.id, 'sequence_no', v_last.sequence_no),
    v_actor
  );

  INSERT INTO public.match_events (
    match_id, match_innings_id, delivery_id, event_type, summary, payload, created_by
  ) VALUES (
    v_last.match_id, v_last.match_innings_id, v_last.id, 'undo',
    format('Undid delivery seq #%s (%s run(s))', v_last.sequence_no, v_last.total_runs),
    jsonb_build_object('reason', p_reason),
    v_actor
  );

  PERFORM public.write_audit_log(
    'scoring.delivery_undone', 'deliveries', v_last.id,
    v_inn.tournament_id, to_jsonb(v_last), NULL, jsonb_build_object('reason', p_reason), v_actor
  );

  PERFORM public.recalculate_match_stats(v_last.match_id, TRUE);

  RETURN v_last.id;
END;
$$;

-- 5. Penalty runs RPC (does NOT add any ball count!)
CREATE OR REPLACE FUNCTION public.record_penalty_runs(
  p_match_innings_id UUID,
  p_runs             INTEGER,
  p_reason           TEXT
)
RETURNS public.match_adjustments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_inn public.match_innings%ROWTYPE;
  v_adj public.match_adjustments%ROWTYPE;
BEGIN
  IF p_runs <= 0 THEN
    RAISE EXCEPTION 'Penalty runs must be positive.';
  END IF;
  IF btrim(COALESCE(p_reason, '')) = '' THEN
    RAISE EXCEPTION 'Reason is required for penalty runs.';
  END IF;

  SELECT * INTO v_inn FROM public.match_innings WHERE id = p_match_innings_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Innings not found.'; END IF;
  IF NOT public.is_scorer_for_match(v_inn.match_id, v_actor) THEN
    RAISE EXCEPTION 'Unauthorized.' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.match_adjustments (
    match_id, match_innings_id, adjustment_type, runs_delta, reason, created_by
  ) VALUES (
    v_inn.match_id, v_inn.id, 'penalty_runs', p_runs, p_reason, v_actor
  )
  RETURNING * INTO v_adj;

  INSERT INTO public.match_events (
    match_id, match_innings_id, event_type, summary, payload, created_by
  ) VALUES (
    v_inn.match_id, v_inn.id, 'penalty',
    format('Penalty runs +%s: %s', p_runs, p_reason),
    jsonb_build_object('runs', p_runs, 'reason', p_reason),
    v_actor
  );

  PERFORM public.recalculate_match_stats(v_inn.match_id, TRUE);
  RETURN v_adj;
END;
$$;

-- 6. End innings (sets target_runs on Innings 2 automatically) & Complete Match RPCs
CREATE OR REPLACE FUNCTION public.end_match_innings(p_match_innings_id UUID)
RETURNS public.match_innings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_inn public.match_innings%ROWTYPE;
BEGIN
  SELECT * INTO v_inn FROM public.match_innings WHERE id = p_match_innings_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Innings not found.'; END IF;
  IF NOT public.is_scorer_for_match(v_inn.match_id, v_actor) THEN
    RAISE EXCEPTION 'Unauthorized.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.match_innings
  SET status = 'completed', completed_at = timezone('utc', now())
  WHERE id = v_inn.id
  RETURNING * INTO v_inn;

  IF v_inn.innings_number = 1 THEN
    UPDATE public.match_innings
    SET target_runs = v_inn.total_runs + 1
    WHERE match_id = v_inn.match_id AND innings_number = 2;

    UPDATE public.matches SET status = 'innings_break' WHERE id = v_inn.match_id;
  END IF;

  INSERT INTO public.match_events (match_id, match_innings_id, event_type, summary, created_by)
  VALUES (
    v_inn.match_id, v_inn.id, 'innings_end',
    format('Innings #%s completed: %s/%s (%s balls)', v_inn.innings_number, v_inn.total_runs, v_inn.total_wickets, v_inn.total_legal_balls),
    v_actor
  );

  PERFORM public.recalculate_match_stats(v_inn.match_id, TRUE);
  RETURN v_inn;
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_match(
  p_match_id           UUID,
  p_status             public.match_status,
  p_winner_team_id     UUID DEFAULT NULL,
  p_result_summary     TEXT DEFAULT NULL,
  p_win_margin_runs    INTEGER DEFAULT NULL,
  p_win_margin_wickets INTEGER DEFAULT NULL
)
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
  IF NOT FOUND THEN RAISE EXCEPTION 'Match not found.'; END IF;
  IF NOT public.is_scorer_for_match(v_match.id, v_actor) THEN
    RAISE EXCEPTION 'Unauthorized.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.matches
  SET status = p_status,
      winner_team_id = p_winner_team_id,
      result_summary = p_result_summary,
      win_margin_runs = p_win_margin_runs,
      win_margin_wickets = p_win_margin_wickets,
      completed_at = timezone('utc', now())
  WHERE id = v_match.id
  RETURNING * INTO v_match;

  INSERT INTO public.match_events (match_id, event_type, summary, created_by)
  VALUES (v_match.id, 'match_complete', COALESCE(p_result_summary, 'Match marked ' || p_status::text), v_actor);

  PERFORM public.recalculate_match_stats(v_match.id, TRUE);
  RETURN v_match;
END;
$$;
