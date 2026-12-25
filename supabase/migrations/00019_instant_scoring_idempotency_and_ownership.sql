-- ============================================================================
-- Migration 00019: Instant Cricket Scoring — Idempotency & Single-Writer Lease
-- 1. Adds client_event_id UUID (unique when NOT NULL) to public.deliveries
--    so network retries / timeouts after DB commit NEVER create duplicates.
-- 2. Adds single-writer scoring ownership lease columns to public.match_innings
--    plus acquire_scoring_ownership / release_scoring_ownership RPCs.
-- 3. Updates record_delivery_v2 with optional p_client_event_id & p_device_id
--    while keeping full backward compatibility and existing cricket laws.
-- 4. Publishes matches, match_innings, and deliveries to supabase_realtime.
-- ============================================================================

-- 1. Idempotency key on deliveries
ALTER TABLE public.deliveries
  ADD COLUMN IF NOT EXISTS client_event_id UUID;

CREATE UNIQUE INDEX IF NOT EXISTS uq_deliveries_client_event_id
  ON public.deliveries(client_event_id)
  WHERE client_event_id IS NOT NULL;

-- 2. Single-writer scoring lease on match_innings
ALTER TABLE public.match_innings
  ADD COLUMN IF NOT EXISTS scoring_owner_user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS scoring_owner_device_id TEXT,
  ADD COLUMN IF NOT EXISTS scoring_lease_expires_at TIMESTAMPTZ;

-- 3. Ensure live match tables are published to supabase_realtime
DO $$
DECLARE
  v_table TEXT;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH v_table IN ARRAY ARRAY['matches', 'match_innings', 'deliveries']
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

-- 4. Acquire / renew / explicitly transfer single-writer scoring ownership
CREATE OR REPLACE FUNCTION public.acquire_scoring_ownership(
  p_match_innings_id UUID,
  p_device_id        TEXT,
  p_force_transfer   BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_now TIMESTAMPTZ := timezone('utc', now());
  v_inn public.match_innings%ROWTYPE;
  v_owner_name TEXT;
  v_lease_duration INTERVAL := interval '10 minutes';
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF NULLIF(btrim(COALESCE(p_device_id, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Device ID is required for scoring ownership.';
  END IF;

  SELECT * INTO v_inn FROM public.match_innings WHERE id = p_match_innings_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Match innings % not found.', p_match_innings_id;
  END IF;

  IF NOT public.is_scorer_for_match(v_inn.match_id, v_actor) THEN
    RAISE EXCEPTION 'Unauthorized: only assigned scorer or admin can take scoring control.'
      USING ERRCODE = '42501';
  END IF;

  IF v_inn.scoring_owner_device_id IS NOT NULL
     AND v_inn.scoring_owner_device_id <> p_device_id
     AND v_inn.scoring_lease_expires_at IS NOT NULL
     AND v_inn.scoring_lease_expires_at > v_now
     AND NOT COALESCE(p_force_transfer, FALSE) THEN
    SELECT COALESCE(NULLIF(btrim(full_name), ''), 'Another scorer')
      INTO v_owner_name
    FROM public.user_profiles WHERE user_id = v_inn.scoring_owner_user_id;

    RETURN jsonb_build_object(
      'acquired', FALSE,
      'owner_user_id', v_inn.scoring_owner_user_id,
      'owner_name', COALESCE(v_owner_name, 'Another scorer'),
      'owner_device_id', v_inn.scoring_owner_device_id,
      'expires_at', v_inn.scoring_lease_expires_at
    );
  END IF;

  IF v_inn.scoring_owner_device_id IS NOT NULL
     AND v_inn.scoring_owner_device_id <> p_device_id
     AND COALESCE(p_force_transfer, FALSE) THEN
    INSERT INTO public.match_events (match_id, match_innings_id, event_type, summary, payload, created_by)
    VALUES (
      v_inn.match_id,
      v_inn.id,
      'scoring_ownership_transfer',
      'Scoring control transferred to a new device',
      jsonb_build_object('previous_owner_user_id', v_inn.scoring_owner_user_id, 'new_owner_user_id', v_actor),
      v_actor
    );
  END IF;

  UPDATE public.match_innings
  SET scoring_owner_user_id = v_actor,
      scoring_owner_device_id = p_device_id,
      scoring_lease_expires_at = v_now + v_lease_duration
  WHERE id = v_inn.id
  RETURNING * INTO v_inn;

  SELECT COALESCE(NULLIF(btrim(full_name), ''), 'Scorer')
    INTO v_owner_name
  FROM public.user_profiles WHERE user_id = v_actor;

  RETURN jsonb_build_object(
    'acquired', TRUE,
    'owner_user_id', v_inn.scoring_owner_user_id,
    'owner_name', COALESCE(v_owner_name, 'Scorer'),
    'owner_device_id', v_inn.scoring_owner_device_id,
    'expires_at', v_inn.scoring_lease_expires_at
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.release_scoring_ownership(
  p_match_innings_id UUID,
  p_device_id        TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_inn public.match_innings%ROWTYPE;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_inn FROM public.match_innings WHERE id = p_match_innings_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('released', FALSE);
  END IF;

  IF v_inn.scoring_owner_device_id = p_device_id OR public.is_super_admin(v_actor) THEN
    UPDATE public.match_innings
    SET scoring_owner_user_id = NULL,
        scoring_owner_device_id = NULL,
        scoring_lease_expires_at = NULL
    WHERE id = v_inn.id;
    RETURN jsonb_build_object('released', TRUE);
  END IF;

  RETURN jsonb_build_object('released', FALSE);
END;
$$;

-- 5. Replace 12-arg record_delivery_v2 with idempotent, lease-aware 14-arg version
--    (keeps exact default signature compatibility for all existing callers)
DROP FUNCTION IF EXISTS public.record_delivery_v2(
  UUID, UUID, UUID, UUID, INTEGER, JSONB, public.dismissal_type, UUID, UUID, UUID, TEXT, BOOLEAN
);

CREATE OR REPLACE FUNCTION public.record_delivery_v2(
  p_match_innings_id    UUID,
  p_bowler_id           UUID,
  p_striker_id          UUID,
  p_non_striker_id      UUID,
  p_runs_off_bat        INTEGER DEFAULT 0,
  p_extras              JSONB DEFAULT '[]'::jsonb,
  p_dismissal_type      public.dismissal_type DEFAULT NULL,
  p_dismissed_player_id UUID DEFAULT NULL,
  p_fielder_id          UUID DEFAULT NULL,
  p_assist_fielder_id   UUID DEFAULT NULL,
  p_commentary          TEXT DEFAULT NULL,
  p_is_free_hit         BOOLEAN DEFAULT FALSE,
  p_client_event_id     UUID DEFAULT NULL,
  p_device_id           TEXT DEFAULT NULL
)
RETURNS public.deliveries
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_now TIMESTAMPTZ := timezone('utc', now());
  v_inn public.match_innings%ROWTYPE;
  v_match public.matches%ROWTYPE;
  v_existing public.deliveries%ROWTYPE;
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
  v_owner_name TEXT;
  v_delivery public.deliveries%ROWTYPE;
BEGIN
  -- Lock innings & match first to serialize concurrent retries cleanly
  SELECT * INTO v_inn FROM public.match_innings WHERE id = p_match_innings_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Match innings % not found.', p_match_innings_id;
  END IF;

  SELECT * INTO v_match FROM public.matches WHERE id = v_inn.match_id FOR UPDATE;
  IF NOT public.is_scorer_for_match(v_match.id, v_actor) THEN
    RAISE EXCEPTION 'Unauthorized: only assigned scorer or admin can score this match.'
      USING ERRCODE = '42501';
  END IF;

  -- Idempotency check: if this client_event_id was already committed, return the original row
  IF p_client_event_id IS NOT NULL THEN
    SELECT * INTO v_existing
    FROM public.deliveries
    WHERE client_event_id = p_client_event_id
    LIMIT 1;
    IF FOUND THEN
      RETURN v_existing;
    END IF;
  END IF;

  -- Single-writer ownership check (enforced when caller supplies p_device_id)
  IF NULLIF(btrim(COALESCE(p_device_id, '')), '') IS NOT NULL THEN
    IF v_inn.scoring_owner_device_id IS NOT NULL
       AND v_inn.scoring_owner_device_id <> p_device_id
       AND v_inn.scoring_lease_expires_at IS NOT NULL
       AND v_inn.scoring_lease_expires_at > v_now THEN
      SELECT COALESCE(NULLIF(btrim(full_name), ''), 'Another scorer')
        INTO v_owner_name
      FROM public.user_profiles WHERE user_id = v_inn.scoring_owner_user_id;

      RAISE EXCEPTION 'SCORING_LOCKED: % currently holds scoring control on another device. Request transfer to score here.',
        COALESCE(v_owner_name, 'Another scorer')
        USING ERRCODE = '40001';
    END IF;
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

  IF v_has_wide AND v_has_noball THEN
    RAISE EXCEPTION 'Invalid delivery: a ball cannot be both a wide and a no-ball.';
  END IF;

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
    is_boundary_four, is_boundary_six, commentary, recorded_by, client_event_id
  ) VALUES (
    v_match.id, v_inn.id, v_seq, v_over_no, v_ball_in_over,
    p_bowler_id, p_striker_id, p_non_striker_id,
    v_is_legal, p_is_free_hit, p_runs_off_bat, v_extras_total, v_total_runs,
    (p_runs_off_bat = 4), (p_runs_off_bat = 6), p_commentary, v_actor, p_client_event_id
  )
  RETURNING * INTO v_delivery;

  v_runs_for_rotation := p_runs_off_bat + v_bye_legbye_runs + GREATEST(0, v_wide_runs - 1);
  v_strike_rotated := (v_runs_for_rotation % 2 = 1);

  INSERT INTO public.delivery_batting (
    delivery_id, batsman_id, runs_scored, balls_faced, is_four, is_six, strike_rotated
  ) VALUES (
    v_delivery.id, p_striker_id, p_runs_off_bat, v_batsman_balls_faced,
    (p_runs_off_bat = 4), (p_runs_off_bat = 6), v_strike_rotated
  );

  FOR v_extra IN SELECT * FROM jsonb_array_elements(COALESCE(p_extras, '[]'::jsonb)) LOOP
    INSERT INTO public.delivery_extras (delivery_id, extra_type, runs)
    VALUES (
      v_delivery.id,
      (v_extra ->> 'type')::public.extra_type,
      (v_extra ->> 'runs')::integer
    );
  END LOOP;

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
      started_at = COALESCE(started_at, v_now),
      current_striker_id = v_new_striker,
      current_non_striker_id = v_new_non_striker,
      current_bowler_id = CASE WHEN v_over_completed THEN NULL ELSE p_bowler_id END,
      scoring_owner_user_id = CASE WHEN NULLIF(btrim(COALESCE(p_device_id, '')), '') IS NOT NULL THEN v_actor ELSE scoring_owner_user_id END,
      scoring_owner_device_id = COALESCE(NULLIF(btrim(COALESCE(p_device_id, '')), ''), scoring_owner_device_id),
      scoring_lease_expires_at = CASE WHEN NULLIF(btrim(COALESCE(p_device_id, '')), '') IS NOT NULL THEN v_now + interval '10 minutes' ELSE scoring_lease_expires_at END
  WHERE id = v_inn.id;

  IF v_match.status IN ('scheduled', 'toss_done', 'innings_break') THEN
    UPDATE public.matches
    SET status = CASE WHEN v_inn.innings_type = 'super_over' THEN 'super_over'::public.match_status ELSE 'live'::public.match_status END,
        started_at = COALESCE(started_at, v_now)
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
      'client_event_id', p_client_event_id,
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

NOTIFY pgrst, 'reload schema';
