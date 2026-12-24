-- ============================================================================
-- Migration 00004: Matches, Ball-by-Ball Scoring, Corrections, Stats & Points
-- Multi-Tournament Cricket Management Platform (CricArena)
-- ============================================================================

-- ============================================================================
-- 22. matches
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.matches (
  id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id            UUID NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  match_number             INTEGER NOT NULL,
  stage                    public.match_stage NOT NULL DEFAULT 'league',
  title                    TEXT,
  home_team_id             UUID NOT NULL REFERENCES public.tournament_teams(id) ON DELETE RESTRICT,
  away_team_id             UUID NOT NULL REFERENCES public.tournament_teams(id) ON DELETE RESTRICT,
  venue                    TEXT,
  city                     TEXT,
  scheduled_at             TIMESTAMPTZ,
  overs_per_innings        INTEGER NOT NULL DEFAULT 20,
  balls_per_over           INTEGER NOT NULL DEFAULT 6,
  super_over_enabled       BOOLEAN NOT NULL DEFAULT TRUE,
  status                   public.match_status NOT NULL DEFAULT 'scheduled',
  toss_winner_team_id      UUID REFERENCES public.tournament_teams(id) ON DELETE SET NULL,
  toss_decision            public.toss_decision,
  winner_team_id           UUID REFERENCES public.tournament_teams(id) ON DELETE SET NULL,
  result_summary           TEXT,
  win_margin_runs          INTEGER,
  win_margin_wickets       INTEGER,
  player_of_match_id       UUID REFERENCES public.players(id) ON DELETE SET NULL,
  assigned_scorer_user_id  UUID REFERENCES public.users(id) ON DELETE SET NULL,
  is_published             BOOLEAN NOT NULL DEFAULT TRUE,
  started_at               TIMESTAMPTZ,
  completed_at             TIMESTAMPTZ,
  created_by               UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at               TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  UNIQUE (tournament_id, match_number),
  CONSTRAINT chk_matches_distinct_teams CHECK (home_team_id <> away_team_id),
  CONSTRAINT chk_matches_overs CHECK (overs_per_innings BETWEEN 1 AND 90),
  CONSTRAINT chk_matches_balls_per_over CHECK (balls_per_over BETWEEN 4 AND 8)
);

CREATE INDEX IF NOT EXISTS idx_matches_tournament_status ON public.matches(tournament_id, status, scheduled_at);
CREATE INDEX IF NOT EXISTS idx_matches_scorer ON public.matches(assigned_scorer_user_id);

CREATE TRIGGER trg_matches_updated_at
  BEFORE UPDATE ON public.matches
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.is_scorer_for_match(
  p_match_id UUID,
  p_user_id UUID DEFAULT auth.uid()
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.matches m
    WHERE m.id = p_match_id
      AND (
        m.assigned_scorer_user_id = p_user_id
        OR public.is_tournament_admin(m.tournament_id, p_user_id)
        OR public.has_tournament_role(m.tournament_id, 'scorer', p_user_id)
      )
  );
$$;

-- ============================================================================
-- 23. match_innings
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.match_innings (
  id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id                 UUID NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  tournament_id            UUID NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  innings_number           INTEGER NOT NULL,
  innings_type             public.innings_type NOT NULL DEFAULT 'regular',
  batting_team_id          UUID NOT NULL REFERENCES public.tournament_teams(id) ON DELETE RESTRICT,
  bowling_team_id          UUID NOT NULL REFERENCES public.tournament_teams(id) ON DELETE RESTRICT,
  status                   public.innings_status NOT NULL DEFAULT 'not_started',
  target_runs              INTEGER,
  total_runs               INTEGER NOT NULL DEFAULT 0,
  total_wickets            INTEGER NOT NULL DEFAULT 0,
  total_legal_balls        INTEGER NOT NULL DEFAULT 0,
  extras_total             INTEGER NOT NULL DEFAULT 0,
  penalty_runs             INTEGER NOT NULL DEFAULT 0,
  max_overs                INTEGER NOT NULL DEFAULT 20,
  is_all_out               BOOLEAN NOT NULL DEFAULT FALSE,
  current_striker_id       UUID REFERENCES public.players(id) ON DELETE SET NULL,
  current_non_striker_id   UUID REFERENCES public.players(id) ON DELETE SET NULL,
  current_bowler_id        UUID REFERENCES public.players(id) ON DELETE SET NULL,
  started_at               TIMESTAMPTZ,
  completed_at             TIMESTAMPTZ,
  created_at               TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  UNIQUE (match_id, innings_number),
  CONSTRAINT chk_mi_distinct_teams CHECK (batting_team_id <> bowling_team_id),
  CONSTRAINT chk_mi_number_pos CHECK (innings_number > 0),
  CONSTRAINT chk_mi_runs_nonneg CHECK (total_runs >= 0),
  CONSTRAINT chk_mi_wickets_range CHECK (total_wickets BETWEEN 0 AND 10),
  CONSTRAINT chk_mi_balls_nonneg CHECK (total_legal_balls >= 0)
);

CREATE INDEX IF NOT EXISTS idx_mi_match ON public.match_innings(match_id, innings_number);

CREATE TRIGGER trg_match_innings_updated_at
  BEFORE UPDATE ON public.match_innings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 24. deliveries (ordered ball-by-ball event log)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.deliveries (
  id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id                 UUID NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  match_innings_id         UUID NOT NULL REFERENCES public.match_innings(id) ON DELETE CASCADE,
  sequence_no              INTEGER NOT NULL,
  over_number              INTEGER NOT NULL, -- 0-indexed completed overs before delivery
  ball_in_over             INTEGER NOT NULL, -- 1..balls_per_over for legal balls
  bowler_id                UUID NOT NULL REFERENCES public.players(id) ON DELETE RESTRICT,
  striker_id               UUID NOT NULL REFERENCES public.players(id) ON DELETE RESTRICT,
  non_striker_id           UUID NOT NULL REFERENCES public.players(id) ON DELETE RESTRICT,
  is_legal_delivery        BOOLEAN NOT NULL DEFAULT TRUE,
  is_free_hit              BOOLEAN NOT NULL DEFAULT FALSE,
  runs_off_bat             INTEGER NOT NULL DEFAULT 0,
  extras_runs              INTEGER NOT NULL DEFAULT 0,
  total_runs               INTEGER NOT NULL DEFAULT 0,
  is_boundary_four         BOOLEAN NOT NULL DEFAULT FALSE,
  is_boundary_six          BOOLEAN NOT NULL DEFAULT FALSE,
  commentary               TEXT,
  is_voided                BOOLEAN NOT NULL DEFAULT FALSE,
  superseded_by_delivery_id UUID REFERENCES public.deliveries(id) ON DELETE SET NULL,
  correction_reason        TEXT,
  recorded_by              UUID REFERENCES public.users(id) ON DELETE SET NULL,
  recorded_at              TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  UNIQUE (match_innings_id, sequence_no),
  CONSTRAINT chk_del_seq_pos CHECK (sequence_no > 0),
  CONSTRAINT chk_del_over_nonneg CHECK (over_number >= 0),
  CONSTRAINT chk_del_ball_nonneg CHECK (ball_in_over >= 0),
  CONSTRAINT chk_del_batsmen_distinct CHECK (striker_id <> non_striker_id),
  CONSTRAINT chk_del_runs_nonneg CHECK (runs_off_bat >= 0 AND extras_runs >= 0 AND total_runs = runs_off_bat + extras_runs)
);

CREATE INDEX IF NOT EXISTS idx_del_innings_active
  ON public.deliveries(match_innings_id, sequence_no)
  WHERE is_voided = FALSE;
CREATE INDEX IF NOT EXISTS idx_del_match ON public.deliveries(match_id);
CREATE INDEX IF NOT EXISTS idx_del_bowler ON public.deliveries(bowler_id);
CREATE INDEX IF NOT EXISTS idx_del_striker ON public.deliveries(striker_id);

-- ============================================================================
-- 25. delivery_batting
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.delivery_batting (
  delivery_id         UUID PRIMARY KEY REFERENCES public.deliveries(id) ON DELETE CASCADE,
  batsman_id          UUID NOT NULL REFERENCES public.players(id) ON DELETE RESTRICT,
  runs_scored         INTEGER NOT NULL DEFAULT 0,
  balls_faced         INTEGER NOT NULL DEFAULT 1, -- 0 on wide, 1 on legal & no-ball
  is_four             BOOLEAN NOT NULL DEFAULT FALSE,
  is_six              BOOLEAN NOT NULL DEFAULT FALSE,
  strike_rotated      BOOLEAN NOT NULL DEFAULT FALSE,
  CONSTRAINT chk_db_runs_nonneg CHECK (runs_scored >= 0),
  CONSTRAINT chk_db_balls_range CHECK (balls_faced IN (0, 1))
);

-- ============================================================================
-- 26. delivery_extras
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.delivery_extras (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  delivery_id UUID NOT NULL REFERENCES public.deliveries(id) ON DELETE CASCADE,
  extra_type  public.extra_type NOT NULL,
  runs        INTEGER NOT NULL,
  CONSTRAINT chk_de_runs_pos CHECK (runs > 0)
);

CREATE INDEX IF NOT EXISTS idx_de_delivery ON public.delivery_extras(delivery_id);

-- ============================================================================
-- 27. delivery_wickets
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.delivery_wickets (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  delivery_id          UUID NOT NULL UNIQUE REFERENCES public.deliveries(id) ON DELETE CASCADE,
  dismissed_player_id  UUID NOT NULL REFERENCES public.players(id) ON DELETE RESTRICT,
  bowler_id            UUID REFERENCES public.players(id) ON DELETE RESTRICT,
  fielder_id           UUID REFERENCES public.players(id) ON DELETE RESTRICT,
  assist_fielder_id    UUID REFERENCES public.players(id) ON DELETE RESTRICT,
  dismissal_type       public.dismissal_type NOT NULL,
  is_credited_to_bowler BOOLEAN NOT NULL DEFAULT TRUE,
  dismissal_text       TEXT
);

CREATE INDEX IF NOT EXISTS idx_dw_dismissed ON public.delivery_wickets(dismissed_player_id);
CREATE INDEX IF NOT EXISTS idx_dw_fielder ON public.delivery_wickets(fielder_id);

-- ============================================================================
-- 28. match_adjustments (penalty runs, DLS, audited manual corrections)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.match_adjustments (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id          UUID NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  match_innings_id  UUID REFERENCES public.match_innings(id) ON DELETE CASCADE,
  adjustment_type   TEXT NOT NULL, -- penalty_runs | target_override | delivery_correction | stat_override
  runs_delta        INTEGER NOT NULL DEFAULT 0,
  new_target_runs   INTEGER,
  new_max_overs     INTEGER,
  reason            TEXT NOT NULL,
  metadata          JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by        UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT chk_ma_reason_nonempty CHECK (btrim(reason) <> '')
);

CREATE INDEX IF NOT EXISTS idx_ma_match ON public.match_adjustments(match_id, created_at DESC);

-- ============================================================================
-- 29. match_events (immutable lifecycle & scoring event timeline)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.match_events (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id          UUID NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  match_innings_id  UUID REFERENCES public.match_innings(id) ON DELETE CASCADE,
  delivery_id       UUID REFERENCES public.deliveries(id) ON DELETE SET NULL,
  event_type        TEXT NOT NULL, -- toss | innings_start | delivery | wicket | over_complete | correction | innings_end | super_over_start | match_complete
  summary           TEXT NOT NULL,
  payload           JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by        UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_me_match_time ON public.match_events(match_id, created_at DESC);

-- ============================================================================
-- 30. player_match_batting_stats
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.player_match_batting_stats (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id       UUID NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  match_id            UUID NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  match_innings_id    UUID NOT NULL REFERENCES public.match_innings(id) ON DELETE CASCADE,
  tournament_team_id  UUID NOT NULL REFERENCES public.tournament_teams(id) ON DELETE RESTRICT,
  player_id           UUID NOT NULL REFERENCES public.players(id) ON DELETE RESTRICT,
  batting_order       INTEGER NOT NULL DEFAULT 0,
  runs                INTEGER NOT NULL DEFAULT 0,
  balls_faced         INTEGER NOT NULL DEFAULT 0,
  fours               INTEGER NOT NULL DEFAULT 0,
  sixes               INTEGER NOT NULL DEFAULT 0,
  strike_rate         NUMERIC(7,2) NOT NULL DEFAULT 0.00,
  is_out              BOOLEAN NOT NULL DEFAULT FALSE,
  dismissal_type      public.dismissal_type,
  dismissal_text      TEXT DEFAULT 'not out',
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  UNIQUE (match_innings_id, player_id)
);

CREATE INDEX IF NOT EXISTS idx_pmbs_tournament_player ON public.player_match_batting_stats(tournament_id, player_id);

-- ============================================================================
-- 31. player_match_bowling_stats
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.player_match_bowling_stats (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id       UUID NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  match_id            UUID NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  match_innings_id    UUID NOT NULL REFERENCES public.match_innings(id) ON DELETE CASCADE,
  tournament_team_id  UUID NOT NULL REFERENCES public.tournament_teams(id) ON DELETE RESTRICT,
  player_id           UUID NOT NULL REFERENCES public.players(id) ON DELETE RESTRICT,
  legal_balls         INTEGER NOT NULL DEFAULT 0,
  overs_display       NUMERIC(5,1) NOT NULL DEFAULT 0.0,
  maidens             INTEGER NOT NULL DEFAULT 0,
  runs_conceded       INTEGER NOT NULL DEFAULT 0,
  wickets             INTEGER NOT NULL DEFAULT 0,
  wides               INTEGER NOT NULL DEFAULT 0,
  no_balls            INTEGER NOT NULL DEFAULT 0,
  economy             NUMERIC(7,2) NOT NULL DEFAULT 0.00,
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  UNIQUE (match_innings_id, player_id)
);

CREATE INDEX IF NOT EXISTS idx_pmbw_tournament_player ON public.player_match_bowling_stats(tournament_id, player_id);

-- ============================================================================
-- 32. player_match_fielding_stats
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.player_match_fielding_stats (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id       UUID NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  match_id            UUID NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  tournament_team_id  UUID NOT NULL REFERENCES public.tournament_teams(id) ON DELETE RESTRICT,
  player_id           UUID NOT NULL REFERENCES public.players(id) ON DELETE RESTRICT,
  catches             INTEGER NOT NULL DEFAULT 0,
  run_outs            INTEGER NOT NULL DEFAULT 0,
  stumpings           INTEGER NOT NULL DEFAULT 0,
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  UNIQUE (match_id, player_id)
);

CREATE INDEX IF NOT EXISTS idx_pmfs_tournament_player ON public.player_match_fielding_stats(tournament_id, player_id);

-- ============================================================================
-- 33. player_tournament_stats (derived aggregates per tournament)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.player_tournament_stats (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id          UUID NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  player_id              UUID NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  matches_played         INTEGER NOT NULL DEFAULT 0,
  -- Batting
  batting_innings        INTEGER NOT NULL DEFAULT 0,
  not_outs               INTEGER NOT NULL DEFAULT 0,
  runs_scored            INTEGER NOT NULL DEFAULT 0,
  balls_faced            INTEGER NOT NULL DEFAULT 0,
  highest_score          INTEGER NOT NULL DEFAULT 0,
  highest_score_not_out  BOOLEAN NOT NULL DEFAULT FALSE,
  batting_average        NUMERIC(7,2) NOT NULL DEFAULT 0.00,
  batting_strike_rate    NUMERIC(7,2) NOT NULL DEFAULT 0.00,
  fours                  INTEGER NOT NULL DEFAULT 0,
  sixes                  INTEGER NOT NULL DEFAULT 0,
  fifties                INTEGER NOT NULL DEFAULT 0,
  hundreds               INTEGER NOT NULL DEFAULT 0,
  -- Bowling
  bowling_innings        INTEGER NOT NULL DEFAULT 0,
  legal_balls_bowled     INTEGER NOT NULL DEFAULT 0,
  overs_bowled           NUMERIC(6,1) NOT NULL DEFAULT 0.0,
  maidens                INTEGER NOT NULL DEFAULT 0,
  runs_conceded          INTEGER NOT NULL DEFAULT 0,
  wickets                INTEGER NOT NULL DEFAULT 0,
  bowling_average        NUMERIC(7,2) NOT NULL DEFAULT 0.00,
  bowling_economy        NUMERIC(7,2) NOT NULL DEFAULT 0.00,
  bowling_strike_rate    NUMERIC(7,2) NOT NULL DEFAULT 0.00,
  best_bowling_wickets   INTEGER NOT NULL DEFAULT 0,
  best_bowling_runs      INTEGER NOT NULL DEFAULT 0,
  -- Fielding
  catches                INTEGER NOT NULL DEFAULT 0,
  run_outs               INTEGER NOT NULL DEFAULT 0,
  stumpings              INTEGER NOT NULL DEFAULT 0,
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  UNIQUE (tournament_id, player_id)
);

CREATE INDEX IF NOT EXISTS idx_pts_tournament_runs ON public.player_tournament_stats(tournament_id, runs_scored DESC);
CREATE INDEX IF NOT EXISTS idx_pts_tournament_wkts ON public.player_tournament_stats(tournament_id, wickets DESC);

-- ============================================================================
-- 34. player_career_stats (derived aggregates across ALL tournaments)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.player_career_stats (
  player_id              UUID PRIMARY KEY REFERENCES public.players(id) ON DELETE CASCADE,
  tournaments_played     INTEGER NOT NULL DEFAULT 0,
  matches_played         INTEGER NOT NULL DEFAULT 0,
  -- Batting
  batting_innings        INTEGER NOT NULL DEFAULT 0,
  not_outs               INTEGER NOT NULL DEFAULT 0,
  runs_scored            INTEGER NOT NULL DEFAULT 0,
  balls_faced            INTEGER NOT NULL DEFAULT 0,
  highest_score          INTEGER NOT NULL DEFAULT 0,
  highest_score_not_out  BOOLEAN NOT NULL DEFAULT FALSE,
  batting_average        NUMERIC(7,2) NOT NULL DEFAULT 0.00,
  batting_strike_rate    NUMERIC(7,2) NOT NULL DEFAULT 0.00,
  fours                  INTEGER NOT NULL DEFAULT 0,
  sixes                  INTEGER NOT NULL DEFAULT 0,
  fifties                INTEGER NOT NULL DEFAULT 0,
  hundreds               INTEGER NOT NULL DEFAULT 0,
  -- Bowling
  bowling_innings        INTEGER NOT NULL DEFAULT 0,
  legal_balls_bowled     INTEGER NOT NULL DEFAULT 0,
  overs_bowled           NUMERIC(7,1) NOT NULL DEFAULT 0.0,
  maidens                INTEGER NOT NULL DEFAULT 0,
  runs_conceded          INTEGER NOT NULL DEFAULT 0,
  wickets                INTEGER NOT NULL DEFAULT 0,
  bowling_average        NUMERIC(7,2) NOT NULL DEFAULT 0.00,
  bowling_economy        NUMERIC(7,2) NOT NULL DEFAULT 0.00,
  bowling_strike_rate    NUMERIC(7,2) NOT NULL DEFAULT 0.00,
  best_bowling_wickets   INTEGER NOT NULL DEFAULT 0,
  best_bowling_runs      INTEGER NOT NULL DEFAULT 0,
  -- Fielding
  catches                INTEGER NOT NULL DEFAULT 0,
  run_outs               INTEGER NOT NULL DEFAULT 0,
  stumpings              INTEGER NOT NULL DEFAULT 0,
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

-- ============================================================================
-- 35. tournament_points_table (derived standings + ICC Net Run Rate)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.tournament_points_table (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id       UUID NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  tournament_team_id  UUID NOT NULL REFERENCES public.tournament_teams(id) ON DELETE CASCADE,
  matches_played      INTEGER NOT NULL DEFAULT 0,
  won                 INTEGER NOT NULL DEFAULT 0,
  lost                INTEGER NOT NULL DEFAULT 0,
  tied                INTEGER NOT NULL DEFAULT 0,
  no_result           INTEGER NOT NULL DEFAULT 0,
  points              INTEGER NOT NULL DEFAULT 0,
  runs_scored         INTEGER NOT NULL DEFAULT 0,
  balls_faced         INTEGER NOT NULL DEFAULT 0,
  runs_conceded       INTEGER NOT NULL DEFAULT 0,
  balls_bowled        INTEGER NOT NULL DEFAULT 0,
  net_run_rate        NUMERIC(8,4) NOT NULL DEFAULT 0.0000,
  position            INTEGER NOT NULL DEFAULT 1,
  form_last_five      TEXT[] NOT NULL DEFAULT '{}'::text[],
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  UNIQUE (tournament_id, tournament_team_id)
);

CREATE INDEX IF NOT EXISTS idx_tpt_standings ON public.tournament_points_table(tournament_id, points DESC, net_run_rate DESC);

-- ============================================================================
-- Helper: Format legal balls into cricket overs notation (e.g., 14 balls, 6/over -> 2.2)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.balls_to_overs(
  p_legal_balls INTEGER,
  p_balls_per_over INTEGER DEFAULT 6
)
RETURNS NUMERIC
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN p_legal_balls <= 0 THEN 0.0
    ELSE (p_legal_balls / p_balls_per_over)::numeric + ((p_legal_balls % p_balls_per_over)::numeric / 10.0)
  END;
$$;

-- ============================================================================
-- Registration RPCs: register_player_for_tournament & review_tournament_registration
-- ============================================================================

CREATE OR REPLACE FUNCTION public.register_player_for_tournament(
  p_tournament_id              UUID,
  p_player_id                  UUID,
  p_source                     public.registration_source DEFAULT 'self',
  p_requested_base_price_paise BIGINT DEFAULT NULL,
  p_notes                      TEXT DEFAULT NULL
)
RETURNS public.tournament_registrations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_tournament public.tournaments%ROWTYPE;
  v_settings public.tournament_settings%ROWTYPE;
  v_player public.players%ROWTYPE;
  v_spec public.player_specialization;
  v_default_price BIGINT;
  v_initial_status public.registration_status;
  v_reg public.tournament_registrations%ROWTYPE;
  v_is_admin BOOLEAN;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_tournament FROM public.tournaments WHERE id = p_tournament_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tournament % not found.', p_tournament_id;
  END IF;

  SELECT * INTO v_settings FROM public.tournament_settings WHERE tournament_id = p_tournament_id;
  SELECT * INTO v_player FROM public.players WHERE id = p_player_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Player % not found.', p_player_id;
  END IF;

  v_is_admin := public.is_tournament_admin(p_tournament_id, v_actor);

  IF NOT v_is_admin THEN
    IF v_player.user_id IS DISTINCT FROM v_actor THEN
      RAISE EXCEPTION 'Unauthorized: players can only self-register their own profile.'
        USING ERRCODE = '42501';
    END IF;
    IF NOT COALESCE(v_settings.allow_self_registration, TRUE) THEN
      RAISE EXCEPTION 'Self-registration is disabled for this tournament.';
    END IF;
    IF v_tournament.status <> 'registration_open' THEN
      RAISE EXCEPTION 'Registration is not currently open for this tournament (status: %).', v_tournament.status;
    END IF;
    -- Self-registered players ALWAYS require admin approval
    v_initial_status := 'pending';
  ELSE
    v_initial_status := CASE WHEN p_source = 'admin' THEN 'approved'::public.registration_status ELSE 'pending'::public.registration_status END;
  END IF;

  SELECT specialization, default_base_price_paise
    INTO v_spec, v_default_price
  FROM public.player_profiles
  WHERE player_id = p_player_id;

  INSERT INTO public.tournament_registrations (
    tournament_id,
    player_id,
    status,
    source,
    requested_base_price_paise,
    approved_base_price_paise,
    playing_role_snapshot,
    notes,
    submitted_by,
    reviewed_by,
    reviewed_at
  ) VALUES (
    p_tournament_id,
    p_player_id,
    v_initial_status,
    CASE WHEN v_is_admin THEN p_source ELSE 'self'::public.registration_source END,
    COALESCE(p_requested_base_price_paise, v_default_price, v_settings.default_base_price_paise, 10000000),
    CASE WHEN v_initial_status = 'approved' THEN COALESCE(p_requested_base_price_paise, v_default_price, v_settings.default_base_price_paise, 10000000) ELSE NULL END,
    COALESCE(v_spec, 'all_rounder'::public.player_specialization),
    p_notes,
    v_actor,
    CASE WHEN v_initial_status = 'approved' THEN v_actor ELSE NULL END,
    CASE WHEN v_initial_status = 'approved' THEN timezone('utc', now()) ELSE NULL END
  )
  RETURNING * INTO v_reg;

  PERFORM public.write_audit_log(
    'registration.created',
    'tournament_registrations',
    v_reg.id,
    p_tournament_id,
    NULL,
    jsonb_build_object('player_id', p_player_id, 'status', v_reg.status, 'source', v_reg.source),
    '{}'::jsonb,
    v_actor
  );

  RETURN v_reg;
END;
$$;

CREATE OR REPLACE FUNCTION public.review_tournament_registration(
  p_registration_id          UUID,
  p_new_status               public.registration_status,
  p_approved_base_price_paise BIGINT DEFAULT NULL,
  p_rejection_reason         TEXT DEFAULT NULL
)
RETURNS public.tournament_registrations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_reg public.tournament_registrations%ROWTYPE;
  v_old_status public.registration_status;
BEGIN
  SELECT * INTO v_reg
  FROM public.tournament_registrations
  WHERE id = p_registration_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Registration % not found.', p_registration_id;
  END IF;

  IF NOT public.is_tournament_admin(v_reg.tournament_id, v_actor) THEN
    RAISE EXCEPTION 'Unauthorized: only tournament admin or super admin can review registrations.'
      USING ERRCODE = '42501';
  END IF;

  v_old_status := v_reg.status;

  UPDATE public.tournament_registrations
  SET status = p_new_status,
      approved_base_price_paise = CASE
        WHEN p_new_status = 'approved' THEN COALESCE(p_approved_base_price_paise, v_reg.approved_base_price_paise, v_reg.requested_base_price_paise)
        ELSE v_reg.approved_base_price_paise
      END,
      rejection_reason = CASE WHEN p_new_status = 'rejected' THEN p_rejection_reason ELSE NULL END,
      reviewed_by = v_actor,
      reviewed_at = timezone('utc', now())
  WHERE id = p_registration_id
  RETURNING * INTO v_reg;

  PERFORM public.write_audit_log(
    'registration.' || p_new_status::text,
    'tournament_registrations',
    v_reg.id,
    v_reg.tournament_id,
    jsonb_build_object('status', v_old_status),
    jsonb_build_object('status', v_reg.status, 'approved_base_price_paise', v_reg.approved_base_price_paise, 'reason', p_rejection_reason),
    '{}'::jsonb,
    v_actor
  );

  RETURN v_reg;
END;
$$;

-- ============================================================================
-- Stats Recalculation Engine (Deterministic from Verified Delivery Events)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.recalculate_match_stats(
  p_match_id UUID,
  p_cascade  BOOLEAN DEFAULT TRUE
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_match public.matches%ROWTYPE;
  v_inn public.match_innings%ROWTYPE;
  v_penalty_runs INTEGER;
  v_bat_runs INTEGER;
  v_extras INTEGER;
  v_wickets INTEGER;
  v_legal_balls INTEGER;
BEGIN
  SELECT * INTO v_match FROM public.matches WHERE id = p_match_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Match % not found.', p_match_id;
  END IF;

  -- Clear derived match stats for clean deterministic recompute
  DELETE FROM public.player_match_batting_stats WHERE match_id = p_match_id;
  DELETE FROM public.player_match_bowling_stats WHERE match_id = p_match_id;
  DELETE FROM public.player_match_fielding_stats WHERE match_id = p_match_id;

  FOR v_inn IN
    SELECT * FROM public.match_innings WHERE match_id = p_match_id ORDER BY innings_number
  LOOP
    SELECT
      COALESCE(SUM(d.runs_off_bat), 0),
      COALESCE(SUM(d.extras_runs), 0),
      COUNT(*) FILTER (WHERE d.is_legal_delivery = TRUE)
    INTO v_bat_runs, v_extras, v_legal_balls
    FROM public.deliveries d
    WHERE d.match_innings_id = v_inn.id AND d.is_voided = FALSE;

    SELECT COUNT(*) INTO v_wickets
    FROM public.delivery_wickets dw
    JOIN public.deliveries d ON d.id = dw.delivery_id
    WHERE d.match_innings_id = v_inn.id
      AND d.is_voided = FALSE
      AND dw.dismissal_type <> 'retired_hurt';

    SELECT COALESCE(SUM(ma.runs_delta), 0) INTO v_penalty_runs
    FROM public.match_adjustments ma
    WHERE ma.match_innings_id = v_inn.id AND ma.adjustment_type = 'penalty_runs';

    UPDATE public.match_innings
    SET total_runs = v_bat_runs + v_extras + v_penalty_runs,
        extras_total = v_extras,
        penalty_runs = v_penalty_runs,
        total_wickets = LEAST(v_wickets, 10),
        total_legal_balls = v_legal_balls,
        is_all_out = (v_wickets >= 10)
    WHERE id = v_inn.id;

    -- Skip super_over deliveries from standard career/tournament batting & bowling aggregates
    IF v_inn.innings_type = 'regular' THEN
      -- Batting stats per player in innings
      INSERT INTO public.player_match_batting_stats (
        tournament_id, match_id, match_innings_id, tournament_team_id, player_id,
        batting_order, runs, balls_faced, fours, sixes, strike_rate,
        is_out, dismissal_type, dismissal_text
      )
      SELECT
        v_inn.tournament_id,
        p_match_id,
        v_inn.id,
        v_inn.batting_team_id,
        b.batsman_id,
        ROW_NUMBER() OVER (ORDER BY b.first_seq),
        b.runs,
        b.balls,
        b.fours,
        b.sixes,
        CASE WHEN b.balls > 0 THEN ROUND((b.runs::numeric * 100.0) / b.balls::numeric, 2) ELSE 0.00 END,
        (w.dismissed_player_id IS NOT NULL AND w.dismissal_type <> 'retired_hurt'),
        w.dismissal_type,
        COALESCE(w.dismissal_text, CASE WHEN w.dismissal_type = 'retired_hurt' THEN 'retired hurt' ELSE 'not out' END)
      FROM (
        SELECT
          db.batsman_id,
          MIN(d.sequence_no) AS first_seq,
          SUM(db.runs_scored)::int AS runs,
          SUM(db.balls_faced)::int AS balls,
          COUNT(*) FILTER (WHERE db.is_four)::int AS fours,
          COUNT(*) FILTER (WHERE db.is_six)::int AS sixes
        FROM public.delivery_batting db
        JOIN public.deliveries d ON d.id = db.delivery_id
        WHERE d.match_innings_id = v_inn.id AND d.is_voided = FALSE
        GROUP BY db.batsman_id
      ) b
      LEFT JOIN LATERAL (
        SELECT dw.dismissed_player_id, dw.dismissal_type, dw.dismissal_text
        FROM public.delivery_wickets dw
        JOIN public.deliveries d ON d.id = dw.delivery_id
        WHERE d.match_innings_id = v_inn.id
          AND d.is_voided = FALSE
          AND dw.dismissed_player_id = b.batsman_id
        ORDER BY d.sequence_no DESC
        LIMIT 1
      ) w ON TRUE;

      -- Bowling stats per player in innings (runs conceded = bat + wides + no_balls ONLY)
      INSERT INTO public.player_match_bowling_stats (
        tournament_id, match_id, match_innings_id, tournament_team_id, player_id,
        legal_balls, overs_display, maidens, runs_conceded, wickets, wides, no_balls, economy
      )
      WITH bowler_balls AS (
        SELECT
          d.id AS delivery_id,
          d.bowler_id,
          d.over_number,
          d.is_legal_delivery,
          d.runs_off_bat,
          COALESCE(SUM(de.runs) FILTER (WHERE de.extra_type = 'wide'), 0)::int AS wide_runs,
          COALESCE(SUM(de.runs) FILTER (WHERE de.extra_type = 'no_ball'), 0)::int AS noball_runs
        FROM public.deliveries d
        LEFT JOIN public.delivery_extras de ON de.delivery_id = d.id
        WHERE d.match_innings_id = v_inn.id AND d.is_voided = FALSE
        GROUP BY d.id, d.bowler_id, d.over_number, d.is_legal_delivery, d.runs_off_bat
      ),
      maiden_overs AS (
        SELECT
          bowler_id,
          over_number
        FROM bowler_balls
        GROUP BY bowler_id, over_number
        HAVING COUNT(*) FILTER (WHERE is_legal_delivery) >= v_match.balls_per_over
           AND SUM(runs_off_bat + wide_runs + noball_runs) = 0
      ),
      bowler_wkts AS (
        SELECT
          dw.bowler_id,
          COUNT(*)::int AS wkts
        FROM public.delivery_wickets dw
        JOIN public.deliveries d ON d.id = dw.delivery_id
        WHERE d.match_innings_id = v_inn.id
          AND d.is_voided = FALSE
          AND dw.is_credited_to_bowler = TRUE
          AND dw.bowler_id IS NOT NULL
        GROUP BY dw.bowler_id
      )
      SELECT
        v_inn.tournament_id,
        p_match_id,
        v_inn.id,
        v_inn.bowling_team_id,
        bb.bowler_id,
        COUNT(*) FILTER (WHERE bb.is_legal_delivery)::int AS legal_balls,
        public.balls_to_overs(COUNT(*) FILTER (WHERE bb.is_legal_delivery)::int, v_match.balls_per_over),
        COALESCE((SELECT COUNT(*)::int FROM maiden_overs mo WHERE mo.bowler_id = bb.bowler_id), 0),
        SUM(bb.runs_off_bat + bb.wide_runs + bb.noball_runs)::int AS runs_conceded,
        COALESCE(bw.wkts, 0),
        SUM(CASE WHEN bb.wide_runs > 0 THEN 1 ELSE 0 END)::int AS wides,
        SUM(CASE WHEN bb.noball_runs > 0 THEN 1 ELSE 0 END)::int AS no_balls,
        CASE
          WHEN COUNT(*) FILTER (WHERE bb.is_legal_delivery) > 0
          THEN ROUND(
            (SUM(bb.runs_off_bat + bb.wide_runs + bb.noball_runs)::numeric * v_match.balls_per_over::numeric)
            / (COUNT(*) FILTER (WHERE bb.is_legal_delivery))::numeric,
            2
          )
          ELSE 0.00
        END AS economy
      FROM bowler_balls bb
      LEFT JOIN bowler_wkts bw ON bw.bowler_id = bb.bowler_id
      GROUP BY bb.bowler_id, bw.wkts;
    END IF;
  END LOOP;

  -- Fielding stats across regular innings of this match
  INSERT INTO public.player_match_fielding_stats (
    tournament_id, match_id, tournament_team_id, player_id, catches, run_outs, stumpings
  )
  SELECT
    v_match.tournament_id,
    p_match_id,
    mi.bowling_team_id,
    dw.fielder_id,
    COUNT(*) FILTER (WHERE dw.dismissal_type = 'caught')::int,
    COUNT(*) FILTER (WHERE dw.dismissal_type = 'run_out')::int,
    COUNT(*) FILTER (WHERE dw.dismissal_type = 'stumped')::int
  FROM public.delivery_wickets dw
  JOIN public.deliveries d ON d.id = dw.delivery_id
  JOIN public.match_innings mi ON mi.id = d.match_innings_id
  WHERE d.match_id = p_match_id
    AND d.is_voided = FALSE
    AND mi.innings_type = 'regular'
    AND dw.fielder_id IS NOT NULL
    AND dw.dismissal_type IN ('caught', 'run_out', 'stumped')
  GROUP BY mi.bowling_team_id, dw.fielder_id;

  IF p_cascade THEN
    PERFORM public.recalculate_tournament_stats(v_match.tournament_id);
    PERFORM public.recalculate_tournament_points_table(v_match.tournament_id);
  END IF;
END;
$$;

-- ============================================================================
-- Tournament & Career Stats Rollup RPCs
-- ============================================================================

CREATE OR REPLACE FUNCTION public.recalculate_tournament_stats(p_tournament_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_bpo INTEGER;
  v_affected_players UUID[];
BEGIN
  SELECT COALESCE(balls_per_over, 6) INTO v_bpo
  FROM public.tournament_settings WHERE tournament_id = p_tournament_id;

  SELECT ARRAY(
    SELECT DISTINCT player_id FROM (
      SELECT player_id FROM public.player_match_batting_stats WHERE tournament_id = p_tournament_id
      UNION
      SELECT player_id FROM public.player_match_bowling_stats WHERE tournament_id = p_tournament_id
      UNION
      SELECT player_id FROM public.player_match_fielding_stats WHERE tournament_id = p_tournament_id
      UNION
      SELECT player_id FROM public.player_tournament_stats WHERE tournament_id = p_tournament_id
    ) u
  ) INTO v_affected_players;

  DELETE FROM public.player_tournament_stats WHERE tournament_id = p_tournament_id;

  INSERT INTO public.player_tournament_stats (
    tournament_id, player_id, matches_played,
    batting_innings, not_outs, runs_scored, balls_faced,
    highest_score, highest_score_not_out, batting_average, batting_strike_rate,
    fours, sixes, fifties, hundreds,
    bowling_innings, legal_balls_bowled, overs_bowled, maidens,
    runs_conceded, wickets, bowling_average, bowling_economy, bowling_strike_rate,
    best_bowling_wickets, best_bowling_runs,
    catches, run_outs, stumpings
  )
  WITH all_players AS (
    SELECT DISTINCT player_id, match_id FROM public.player_match_batting_stats WHERE tournament_id = p_tournament_id
    UNION
    SELECT DISTINCT player_id, match_id FROM public.player_match_bowling_stats WHERE tournament_id = p_tournament_id
    UNION
    SELECT DISTINCT player_id, match_id FROM public.player_match_fielding_stats WHERE tournament_id = p_tournament_id
  ),
  match_counts AS (
    SELECT player_id, COUNT(DISTINCT match_id)::int AS matches_played
    FROM all_players
    GROUP BY player_id
  ),
  bat AS (
    SELECT
      player_id,
      COUNT(*)::int AS inn,
      COUNT(*) FILTER (WHERE is_out = FALSE)::int AS not_outs,
      SUM(runs)::int AS runs,
      SUM(balls_faced)::int AS balls,
      MAX(runs)::int AS hs,
      BOOL_OR(is_out = FALSE) FILTER (WHERE runs = (SELECT MAX(b2.runs) FROM public.player_match_batting_stats b2 WHERE b2.tournament_id = p_tournament_id AND b2.player_id = public.player_match_batting_stats.player_id)) AS hs_no,
      SUM(fours)::int AS fours,
      SUM(sixes)::int AS sixes,
      COUNT(*) FILTER (WHERE runs >= 50 AND runs < 100)::int AS fifties,
      COUNT(*) FILTER (WHERE runs >= 100)::int AS hundreds
    FROM public.player_match_batting_stats
    WHERE tournament_id = p_tournament_id
    GROUP BY player_id
  ),
  bowl AS (
    SELECT
      player_id,
      COUNT(*)::int AS inn,
      SUM(legal_balls)::int AS legal_balls,
      SUM(maidens)::int AS maidens,
      SUM(runs_conceded)::int AS runs_conceded,
      SUM(wickets)::int AS wickets
    FROM public.player_match_bowling_stats
    WHERE tournament_id = p_tournament_id
    GROUP BY player_id
  ),
  best_bowl AS (
    SELECT DISTINCT ON (player_id)
      player_id,
      wickets AS bb_wkts,
      runs_conceded AS bb_runs
    FROM public.player_match_bowling_stats
    WHERE tournament_id = p_tournament_id
    ORDER BY player_id, wickets DESC, runs_conceded ASC
  ),
  field AS (
    SELECT
      player_id,
      SUM(catches)::int AS catches,
      SUM(run_outs)::int AS run_outs,
      SUM(stumpings)::int AS stumpings
    FROM public.player_match_fielding_stats
    WHERE tournament_id = p_tournament_id
    GROUP BY player_id
  )
  SELECT
    p_tournament_id,
    mc.player_id,
    mc.matches_played,
    COALESCE(bat.inn, 0),
    COALESCE(bat.not_outs, 0),
    COALESCE(bat.runs, 0),
    COALESCE(bat.balls, 0),
    COALESCE(bat.hs, 0),
    COALESCE(bat.hs_no, FALSE),
    CASE WHEN COALESCE(bat.inn, 0) - COALESCE(bat.not_outs, 0) > 0
      THEN ROUND(bat.runs::numeric / (bat.inn - bat.not_outs)::numeric, 2)
      ELSE COALESCE(bat.runs, 0)::numeric END,
    CASE WHEN COALESCE(bat.balls, 0) > 0
      THEN ROUND((bat.runs::numeric * 100.0) / bat.balls::numeric, 2)
      ELSE 0.00 END,
    COALESCE(bat.fours, 0),
    COALESCE(bat.sixes, 0),
    COALESCE(bat.fifties, 0),
    COALESCE(bat.hundreds, 0),
    COALESCE(bowl.inn, 0),
    COALESCE(bowl.legal_balls, 0),
    public.balls_to_overs(COALESCE(bowl.legal_balls, 0), v_bpo),
    COALESCE(bowl.maidens, 0),
    COALESCE(bowl.runs_conceded, 0),
    COALESCE(bowl.wickets, 0),
    CASE WHEN COALESCE(bowl.wickets, 0) > 0
      THEN ROUND(bowl.runs_conceded::numeric / bowl.wickets::numeric, 2)
      ELSE 0.00 END,
    CASE WHEN COALESCE(bowl.legal_balls, 0) > 0
      THEN ROUND((bowl.runs_conceded::numeric * v_bpo::numeric) / bowl.legal_balls::numeric, 2)
      ELSE 0.00 END,
    CASE WHEN COALESCE(bowl.wickets, 0) > 0
      THEN ROUND(bowl.legal_balls::numeric / bowl.wickets::numeric, 2)
      ELSE 0.00 END,
    COALESCE(bb.bb_wkts, 0),
    COALESCE(bb.bb_runs, 0),
    COALESCE(field.catches, 0),
    COALESCE(field.run_outs, 0),
    COALESCE(field.stumpings, 0)
  FROM match_counts mc
  LEFT JOIN bat ON bat.player_id = mc.player_id
  LEFT JOIN bowl ON bowl.player_id = mc.player_id
  LEFT JOIN best_bowl bb ON bb.player_id = mc.player_id
  LEFT JOIN field ON field.player_id = mc.player_id;

  IF array_length(v_affected_players, 1) IS NOT NULL THEN
    PERFORM public.recalculate_player_career_stats(v_affected_players);
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.recalculate_player_career_stats(p_player_ids UUID[])
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  DELETE FROM public.player_career_stats WHERE player_id = ANY(p_player_ids);

  INSERT INTO public.player_career_stats (
    player_id, tournaments_played, matches_played,
    batting_innings, not_outs, runs_scored, balls_faced,
    highest_score, highest_score_not_out, batting_average, batting_strike_rate,
    fours, sixes, fifties, hundreds,
    bowling_innings, legal_balls_bowled, overs_bowled, maidens,
    runs_conceded, wickets, bowling_average, bowling_economy, bowling_strike_rate,
    best_bowling_wickets, best_bowling_runs,
    catches, run_outs, stumpings
  )
  WITH agg AS (
    SELECT
      player_id,
      COUNT(DISTINCT tournament_id)::int AS t_played,
      SUM(matches_played)::int AS m_played,
      SUM(batting_innings)::int AS b_inn,
      SUM(not_outs)::int AS no_cnt,
      SUM(runs_scored)::int AS runs,
      SUM(balls_faced)::int AS balls,
      MAX(highest_score)::int AS hs,
      SUM(fours)::int AS fours,
      SUM(sixes)::int AS sixes,
      SUM(fifties)::int AS fifties,
      SUM(hundreds)::int AS hundreds,
      SUM(bowling_innings)::int AS bw_inn,
      SUM(legal_balls_bowled)::int AS legal_balls,
      SUM(maidens)::int AS maidens,
      SUM(runs_conceded)::int AS runs_conceded,
      SUM(wickets)::int AS wickets,
      SUM(catches)::int AS catches,
      SUM(run_outs)::int AS run_outs,
      SUM(stumpings)::int AS stumpings
    FROM public.player_tournament_stats
    WHERE player_id = ANY(p_player_ids)
    GROUP BY player_id
  ),
  hs_flag AS (
    SELECT DISTINCT ON (player_id)
      player_id, highest_score_not_out
    FROM public.player_tournament_stats
    WHERE player_id = ANY(p_player_ids)
    ORDER BY player_id, highest_score DESC, highest_score_not_out DESC
  ),
  best_bb AS (
    SELECT DISTINCT ON (player_id)
      player_id, best_bowling_wickets, best_bowling_runs
    FROM public.player_tournament_stats
    WHERE player_id = ANY(p_player_ids)
    ORDER BY player_id, best_bowling_wickets DESC, best_bowling_runs ASC
  )
  SELECT
    a.player_id, a.t_played, a.m_played,
    a.b_inn, a.no_cnt, a.runs, a.balls,
    a.hs, COALESCE(h.highest_score_not_out, FALSE),
    CASE WHEN (a.b_inn - a.no_cnt) > 0 THEN ROUND(a.runs::numeric / (a.b_inn - a.no_cnt)::numeric, 2) ELSE a.runs::numeric END,
    CASE WHEN a.balls > 0 THEN ROUND((a.runs::numeric * 100.0) / a.balls::numeric, 2) ELSE 0.00 END,
    a.fours, a.sixes, a.fifties, a.hundreds,
    a.bw_inn, a.legal_balls, public.balls_to_overs(a.legal_balls, 6), a.maidens,
    a.runs_conceded, a.wickets,
    CASE WHEN a.wickets > 0 THEN ROUND(a.runs_conceded::numeric / a.wickets::numeric, 2) ELSE 0.00 END,
    CASE WHEN a.legal_balls > 0 THEN ROUND((a.runs_conceded::numeric * 6.0) / a.legal_balls::numeric, 2) ELSE 0.00 END,
    CASE WHEN a.wickets > 0 THEN ROUND(a.legal_balls::numeric / a.wickets::numeric, 2) ELSE 0.00 END,
    COALESCE(bb.best_bowling_wickets, 0), COALESCE(bb.best_bowling_runs, 0),
    a.catches, a.run_outs, a.stumpings
  FROM agg a
  LEFT JOIN hs_flag h ON h.player_id = a.player_id
  LEFT JOIN best_bb bb ON bb.player_id = a.player_id;
END;
$$;

-- ============================================================================
-- Points Table Recalculation RPC (with ICC Net Run Rate)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.recalculate_tournament_points_table(p_tournament_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_win_pts INTEGER := 2;
  v_tie_pts INTEGER := 1;
  v_nr_pts  INTEGER := 1;
  v_loss_pts INTEGER := 0;
BEGIN
  SELECT points_for_win, points_for_tie, points_for_no_result, points_for_loss
    INTO v_win_pts, v_tie_pts, v_nr_pts, v_loss_pts
  FROM public.tournament_settings
  WHERE tournament_id = p_tournament_id;

  DELETE FROM public.tournament_points_table WHERE tournament_id = p_tournament_id;

  INSERT INTO public.tournament_points_table (
    tournament_id, tournament_team_id,
    matches_played, won, lost, tied, no_result, points,
    runs_scored, balls_faced, runs_conceded, balls_bowled, net_run_rate, position
  )
  WITH teams AS (
    SELECT id AS tournament_team_id
    FROM public.tournament_teams
    WHERE tournament_id = p_tournament_id AND is_active = TRUE
  ),
  league_matches AS (
    SELECT *
    FROM public.matches
    WHERE tournament_id = p_tournament_id
      AND stage = 'league'
      AND status IN ('completed', 'tied', 'no_result', 'abandoned')
  ),
  team_results AS (
    SELECT
      t.tournament_team_id,
      COUNT(m.id)::int AS played,
      COUNT(m.id) FILTER (WHERE m.status = 'completed' AND m.winner_team_id = t.tournament_team_id)::int AS won,
      COUNT(m.id) FILTER (WHERE m.status = 'completed' AND m.winner_team_id IS NOT NULL AND m.winner_team_id <> t.tournament_team_id)::int AS lost,
      COUNT(m.id) FILTER (WHERE m.status = 'tied')::int AS tied,
      COUNT(m.id) FILTER (WHERE m.status IN ('no_result', 'abandoned'))::int AS nr
    FROM teams t
    LEFT JOIN league_matches m
      ON m.home_team_id = t.tournament_team_id OR m.away_team_id = t.tournament_team_id
    GROUP BY t.tournament_team_id
  ),
  nrr_inputs AS (
    SELECT
      t.tournament_team_id,
      COALESCE(SUM(mi.total_runs) FILTER (WHERE mi.batting_team_id = t.tournament_team_id), 0)::int AS rs,
      -- Per ICC rules: an all-out side faces its full quota of overs for NRR calculation
      COALESCE(SUM(
        CASE WHEN mi.is_all_out THEN mi.max_overs * lm.balls_per_over ELSE mi.total_legal_balls END
      ) FILTER (WHERE mi.batting_team_id = t.tournament_team_id), 0)::int AS bf,
      COALESCE(SUM(mi.total_runs) FILTER (WHERE mi.bowling_team_id = t.tournament_team_id), 0)::int AS rc,
      COALESCE(SUM(
        CASE WHEN mi.is_all_out THEN mi.max_overs * lm.balls_per_over ELSE mi.total_legal_balls END
      ) FILTER (WHERE mi.bowling_team_id = t.tournament_team_id), 0)::int AS bb
    FROM teams t
    LEFT JOIN league_matches lm
      ON (lm.home_team_id = t.tournament_team_id OR lm.away_team_id = t.tournament_team_id)
      AND lm.status IN ('completed', 'tied')
    LEFT JOIN public.match_innings mi
      ON mi.match_id = lm.id AND mi.innings_type = 'regular'
    GROUP BY t.tournament_team_id
  ),
  computed AS (
    SELECT
      tr.tournament_team_id,
      tr.played, tr.won, tr.lost, tr.tied, tr.nr,
      (tr.won * v_win_pts + tr.tied * v_tie_pts + tr.nr * v_nr_pts + tr.lost * v_loss_pts) AS pts,
      ni.rs, ni.bf, ni.rc, ni.bb,
      CASE
        WHEN ni.bf > 0 AND ni.bb > 0
        THEN ROUND(((ni.rs::numeric * 6.0) / ni.bf::numeric) - ((ni.rc::numeric * 6.0) / ni.bb::numeric), 4)
        ELSE 0.0000
      END AS nrr
    FROM team_results tr
    JOIN nrr_inputs ni ON ni.tournament_team_id = tr.tournament_team_id
  )
  SELECT
    p_tournament_id,
    c.tournament_team_id,
    c.played, c.won, c.lost, c.tied, c.nr, c.pts,
    c.rs, c.bf, c.rc, c.bb, c.nrr,
    ROW_NUMBER() OVER (ORDER BY c.pts DESC, c.won DESC, c.nrr DESC, c.rs DESC)::int
  FROM computed c;
END;
$$;

-- ============================================================================
-- Atomic Scoring RPC: record_delivery
-- Handles legal balls, wides, no-balls, byes, leg byes, wickets, strike rotation
-- ============================================================================

CREATE OR REPLACE FUNCTION public.record_delivery(
  p_match_innings_id   UUID,
  p_bowler_id          UUID,
  p_striker_id         UUID,
  p_non_striker_id     UUID,
  p_runs_off_bat       INTEGER DEFAULT 0,
  p_extra_type         public.extra_type DEFAULT NULL,
  p_extra_runs         INTEGER DEFAULT 0,
  p_dismissal_type     public.dismissal_type DEFAULT NULL,
  p_dismissed_player_id UUID DEFAULT NULL,
  p_fielder_id         UUID DEFAULT NULL,
  p_commentary         TEXT DEFAULT NULL,
  p_is_free_hit        BOOLEAN DEFAULT FALSE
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
  v_is_legal BOOLEAN;
  v_seq INTEGER;
  v_over_no INTEGER;
  v_ball_in_over INTEGER;
  v_total_runs INTEGER;
  v_batsman_balls_faced INTEGER;
  v_strike_rotated BOOLEAN := FALSE;
  v_new_striker UUID;
  v_new_non_striker UUID;
  v_over_completed BOOLEAN := FALSE;
  v_delivery public.deliveries%ROWTYPE;
  v_credited_to_bowler BOOLEAN;
  v_dismissal_text TEXT;
  v_runs_for_rotation INTEGER;
  v_new_legal_balls INTEGER;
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

  IF p_runs_off_bat < 0 OR p_extra_runs < 0 THEN
    RAISE EXCEPTION 'Runs cannot be negative.';
  END IF;

  -- Wides & No-balls are NOT legal deliveries
  v_is_legal := (p_extra_type IS NULL OR p_extra_type NOT IN ('wide', 'no_ball'));
  v_batsman_balls_faced := CASE WHEN p_extra_type = 'wide' THEN 0 ELSE 1 END;

  SELECT COALESCE(MAX(sequence_no), 0) + 1 INTO v_seq
  FROM public.deliveries
  WHERE match_innings_id = p_match_innings_id;

  v_over_no := v_inn.total_legal_balls / v_match.balls_per_over;
  v_ball_in_over := CASE
    WHEN v_is_legal THEN (v_inn.total_legal_balls % v_match.balls_per_over) + 1
    ELSE (v_inn.total_legal_balls % v_match.balls_per_over)
  END;
  v_total_runs := p_runs_off_bat + p_extra_runs;

  INSERT INTO public.deliveries (
    match_id, match_innings_id, sequence_no, over_number, ball_in_over,
    bowler_id, striker_id, non_striker_id,
    is_legal_delivery, is_free_hit, runs_off_bat, extras_runs, total_runs,
    is_boundary_four, is_boundary_six, commentary, recorded_by
  ) VALUES (
    v_match.id, v_inn.id, v_seq, v_over_no, v_ball_in_over,
    p_bowler_id, p_striker_id, p_non_striker_id,
    v_is_legal, p_is_free_hit, p_runs_off_bat, p_extra_runs, v_total_runs,
    (p_runs_off_bat = 4), (p_runs_off_bat = 6), p_commentary, v_actor
  )
  RETURNING * INTO v_delivery;

  -- Determine strike rotation (odd runs off bat, or odd bye/leg_bye, or odd wide-plus-runs)
  v_runs_for_rotation := CASE
    WHEN p_extra_type IN ('bye', 'leg_bye') THEN p_extra_runs
    WHEN p_extra_type = 'wide' THEN GREATEST(0, p_extra_runs - 1)
    WHEN p_extra_type = 'no_ball' THEN p_runs_off_bat + GREATEST(0, p_extra_runs - 1)
    ELSE p_runs_off_bat
  END;
  v_strike_rotated := (v_runs_for_rotation % 2 = 1);

  INSERT INTO public.delivery_batting (
    delivery_id, batsman_id, runs_scored, balls_faced, is_four, is_six, strike_rotated
  ) VALUES (
    v_delivery.id, p_striker_id, p_runs_off_bat, v_batsman_balls_faced,
    (p_runs_off_bat = 4), (p_runs_off_bat = 6), v_strike_rotated
  );

  IF p_extra_type IS NOT NULL AND p_extra_runs > 0 THEN
    INSERT INTO public.delivery_extras (delivery_id, extra_type, runs)
    VALUES (v_delivery.id, p_extra_type, p_extra_runs);
  END IF;

  IF p_dismissal_type IS NOT NULL THEN
    v_credited_to_bowler := p_dismissal_type IN (
      'bowled', 'caught', 'caught_and_bowled', 'lbw', 'stumped', 'hit_wicket'
    );
    v_dismissal_text := replace(p_dismissal_type::text, '_', ' ');
    INSERT INTO public.delivery_wickets (
      delivery_id, dismissed_player_id, bowler_id, fielder_id,
      dismissal_type, is_credited_to_bowler, dismissal_text
    ) VALUES (
      v_delivery.id,
      COALESCE(p_dismissed_player_id, p_striker_id),
      CASE WHEN v_credited_to_bowler THEN p_bowler_id ELSE NULL END,
      p_fielder_id,
      p_dismissal_type,
      v_credited_to_bowler,
      v_dismissal_text
    );
  END IF;

  -- Update strike & over progression
  v_new_legal_balls := v_inn.total_legal_balls + CASE WHEN v_is_legal THEN 1 ELSE 0 END;
  v_over_completed := v_is_legal AND (v_new_legal_balls % v_match.balls_per_over = 0);

  IF v_strike_rotated THEN
    v_new_striker := p_non_striker_id;
    v_new_non_striker := p_striker_id;
  ELSE
    v_new_striker := p_striker_id;
    v_new_non_striker := p_non_striker_id;
  END IF;

  -- Swap ends at end of over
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
    v_match.id,
    v_inn.id,
    v_delivery.id,
    CASE WHEN p_dismissal_type IS NOT NULL THEN 'wicket'
         WHEN v_over_completed THEN 'over_complete'
         ELSE 'delivery' END,
    COALESCE(p_commentary, format('%s.%s: %s run(s)%s', v_over_no, v_ball_in_over, v_total_runs,
      CASE WHEN p_dismissal_type IS NOT NULL THEN ' — WICKET (' || p_dismissal_type::text || ')' ELSE '' END)),
    jsonb_build_object(
      'sequence_no', v_seq,
      'runs_off_bat', p_runs_off_bat,
      'extra_type', p_extra_type,
      'extra_runs', p_extra_runs,
      'is_legal', v_is_legal,
      'dismissal_type', p_dismissal_type
    ),
    v_actor
  );

  -- Recompute deterministic match/tournament/career stats & points table
  PERFORM public.recalculate_match_stats(v_match.id, TRUE);

  RETURN v_delivery;
END;
$$;

-- ============================================================================
-- Atomic Scoring Correction RPC: correct_delivery
-- Preserves full audit trail, voids old delivery, inserts replacement, recalculates
-- ============================================================================

CREATE OR REPLACE FUNCTION public.correct_delivery(
  p_delivery_id        UUID,
  p_reason             TEXT,
  p_runs_off_bat       INTEGER,
  p_extra_type         public.extra_type DEFAULT NULL,
  p_extra_runs         INTEGER DEFAULT 0,
  p_dismissal_type     public.dismissal_type DEFAULT NULL,
  p_dismissed_player_id UUID DEFAULT NULL,
  p_fielder_id         UUID DEFAULT NULL
)
RETURNS public.deliveries
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_old public.deliveries%ROWTYPE;
  v_new public.deliveries%ROWTYPE;
  v_seq INTEGER;
  v_is_legal BOOLEAN;
  v_total_runs INTEGER;
BEGIN
  IF btrim(COALESCE(p_reason, '')) = '' THEN
    RAISE EXCEPTION 'Correction reason is required for audit compliance.';
  END IF;

  SELECT * INTO v_old FROM public.deliveries WHERE id = p_delivery_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Delivery % not found.', p_delivery_id;
  END IF;

  IF NOT public.is_scorer_for_match(v_old.match_id, v_actor) THEN
    RAISE EXCEPTION 'Unauthorized: only assigned scorer or admin can correct deliveries.'
      USING ERRCODE = '42501';
  END IF;

  IF v_old.is_voided THEN
    RAISE EXCEPTION 'Delivery % has already been voided/superseded.', p_delivery_id;
  END IF;

  SELECT COALESCE(MAX(sequence_no), 0) + 1 INTO v_seq
  FROM public.deliveries
  WHERE match_innings_id = v_old.match_innings_id;

  v_is_legal := (p_extra_type IS NULL OR p_extra_type NOT IN ('wide', 'no_ball'));
  v_total_runs := p_runs_off_bat + p_extra_runs;

  INSERT INTO public.deliveries (
    match_id, match_innings_id, sequence_no, over_number, ball_in_over,
    bowler_id, striker_id, non_striker_id,
    is_legal_delivery, is_free_hit, runs_off_bat, extras_runs, total_runs,
    is_boundary_four, is_boundary_six, commentary, recorded_by
  ) VALUES (
    v_old.match_id, v_old.match_innings_id, v_seq, v_old.over_number, v_old.ball_in_over,
    v_old.bowler_id, v_old.striker_id, v_old.non_striker_id,
    v_is_legal, v_old.is_free_hit, p_runs_off_bat, p_extra_runs, v_total_runs,
    (p_runs_off_bat = 4), (p_runs_off_bat = 6), 'Corrected: ' || p_reason, v_actor
  )
  RETURNING * INTO v_new;

  INSERT INTO public.delivery_batting (
    delivery_id, batsman_id, runs_scored, balls_faced, is_four, is_six, strike_rotated
  ) VALUES (
    v_new.id, v_old.striker_id, p_runs_off_bat,
    CASE WHEN p_extra_type = 'wide' THEN 0 ELSE 1 END,
    (p_runs_off_bat = 4), (p_runs_off_bat = 6), FALSE
  );

  IF p_extra_type IS NOT NULL AND p_extra_runs > 0 THEN
    INSERT INTO public.delivery_extras (delivery_id, extra_type, runs)
    VALUES (v_new.id, p_extra_type, p_extra_runs);
  END IF;

  IF p_dismissal_type IS NOT NULL THEN
    INSERT INTO public.delivery_wickets (
      delivery_id, dismissed_player_id, bowler_id, fielder_id,
      dismissal_type, is_credited_to_bowler, dismissal_text
    ) VALUES (
      v_new.id,
      COALESCE(p_dismissed_player_id, v_old.striker_id),
      CASE WHEN p_dismissal_type IN ('bowled','caught','caught_and_bowled','lbw','stumped','hit_wicket') THEN v_old.bowler_id ELSE NULL END,
      p_fielder_id,
      p_dismissal_type,
      p_dismissal_type IN ('bowled','caught','caught_and_bowled','lbw','stumped','hit_wicket'),
      replace(p_dismissal_type::text, '_', ' ')
    );
  END IF;

  UPDATE public.deliveries
  SET is_voided = TRUE,
      superseded_by_delivery_id = v_new.id,
      correction_reason = p_reason
  WHERE id = v_old.id;

  INSERT INTO public.match_adjustments (
    match_id, match_innings_id, adjustment_type, runs_delta, reason, metadata, created_by
  ) VALUES (
    v_old.match_id, v_old.match_innings_id, 'delivery_correction',
    v_total_runs - v_old.total_runs, p_reason,
    jsonb_build_object('voided_delivery_id', v_old.id, 'replacement_delivery_id', v_new.id),
    v_actor
  );

  INSERT INTO public.match_events (
    match_id, match_innings_id, delivery_id, event_type, summary, payload, created_by
  ) VALUES (
    v_old.match_id, v_old.match_innings_id, v_new.id, 'correction',
    'Delivery corrected: ' || p_reason,
    jsonb_build_object('old_delivery_id', v_old.id, 'old_runs', v_old.total_runs, 'new_runs', v_total_runs),
    v_actor
  );

  PERFORM public.write_audit_log(
    'scoring.delivery_corrected',
    'deliveries',
    v_old.id,
    (SELECT tournament_id FROM public.matches WHERE id = v_old.match_id),
    to_jsonb(v_old),
    to_jsonb(v_new),
    jsonb_build_object('reason', p_reason),
    v_actor
  );

  PERFORM public.recalculate_match_stats(v_old.match_id, TRUE);

  RETURN v_new;
END;
$$;
