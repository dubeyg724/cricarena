-- ============================================================================
-- Migration 00002: Seasons, Tournaments, Central Players, Registrations & Teams
-- Multi-Tournament Cricket Management Platform (CricArena)
-- ============================================================================

-- ============================================================================
-- 6. seasons
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.seasons (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name        TEXT NOT NULL,
  slug        TEXT NOT NULL UNIQUE,
  year        INTEGER NOT NULL,
  start_date  DATE,
  end_date    DATE,
  is_active   BOOLEAN NOT NULL DEFAULT TRUE,
  created_by  UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT chk_seasons_year CHECK (year BETWEEN 1900 AND 2150),
  CONSTRAINT chk_seasons_dates CHECK (end_date IS NULL OR start_date IS NULL OR end_date >= start_date)
);

CREATE TRIGGER trg_seasons_updated_at
  BEFORE UPDATE ON public.seasons
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 7. tournaments
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.tournaments (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  season_id            UUID REFERENCES public.seasons(id) ON DELETE SET NULL,
  name                 TEXT NOT NULL,
  short_name           TEXT NOT NULL,
  slug                 TEXT NOT NULL UNIQUE,
  season_label         TEXT NOT NULL,
  format               public.tournament_format NOT NULL DEFAULT 't20',
  overs_per_innings    INTEGER NOT NULL DEFAULT 20,
  status               public.tournament_status NOT NULL DEFAULT 'draft',
  city                 TEXT,
  venue_summary        TEXT,
  banner_url           TEXT,
  logo_url             TEXT,
  description          TEXT,
  currency_code        CHAR(3) NOT NULL DEFAULT 'INR',
  start_date           DATE,
  end_date             DATE,
  registration_opens_at TIMESTAMPTZ,
  registration_closes_at TIMESTAMPTZ,
  is_published         BOOLEAN NOT NULL DEFAULT FALSE,
  created_by           UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT chk_tournaments_overs CHECK (overs_per_innings BETWEEN 1 AND 90),
  CONSTRAINT chk_tournaments_dates CHECK (end_date IS NULL OR start_date IS NULL OR end_date >= start_date),
  CONSTRAINT chk_tournaments_reg_window CHECK (
    registration_closes_at IS NULL OR registration_opens_at IS NULL OR registration_closes_at >= registration_opens_at
  ),
  CONSTRAINT chk_tournaments_currency CHECK (currency_code = 'INR')
);

CREATE INDEX IF NOT EXISTS idx_tournaments_season ON public.tournaments(season_id);
CREATE INDEX IF NOT EXISTS idx_tournaments_status ON public.tournaments(status);
CREATE INDEX IF NOT EXISTS idx_tournaments_published ON public.tournaments(is_published) WHERE is_published = TRUE;

CREATE TRIGGER trg_tournaments_updated_at
  BEFORE UPDATE ON public.tournaments
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Attach deferred FK from audit_logs -> tournaments
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_audit_logs_tournament'
  ) THEN
    ALTER TABLE public.audit_logs
      ADD CONSTRAINT fk_audit_logs_tournament
      FOREIGN KEY (tournament_id) REFERENCES public.tournaments(id) ON DELETE SET NULL;
  END IF;
END $$;

-- ============================================================================
-- 8. tournament_settings
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.tournament_settings (
  tournament_id            UUID PRIMARY KEY REFERENCES public.tournaments(id) ON DELETE CASCADE,
  default_initial_purse_paise BIGINT NOT NULL DEFAULT 1000000000, -- ₹1,00,00,000 (1 Cr)
  default_base_price_paise BIGINT NOT NULL DEFAULT 10000000,      -- ₹1,00,000 (1 Lakh)
  default_bid_increment_paise BIGINT NOT NULL DEFAULT 2500000,    -- ₹25,000
  min_squad_size           INTEGER NOT NULL DEFAULT 11,
  max_squad_size           INTEGER NOT NULL DEFAULT 18,
  max_overseas_players     INTEGER,
  allow_self_registration  BOOLEAN NOT NULL DEFAULT TRUE,
  require_registration_approval BOOLEAN NOT NULL DEFAULT TRUE,
  super_over_enabled       BOOLEAN NOT NULL DEFAULT TRUE,
  balls_per_over           INTEGER NOT NULL DEFAULT 6,
  points_for_win           INTEGER NOT NULL DEFAULT 2,
  points_for_tie           INTEGER NOT NULL DEFAULT 1,
  points_for_no_result     INTEGER NOT NULL DEFAULT 1,
  points_for_loss          INTEGER NOT NULL DEFAULT 0,
  updated_by               UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at               TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT chk_ts_purse_nonneg CHECK (default_initial_purse_paise >= 0),
  CONSTRAINT chk_ts_base_nonneg CHECK (default_base_price_paise >= 0),
  CONSTRAINT chk_ts_increment_pos CHECK (default_bid_increment_paise > 0),
  CONSTRAINT chk_ts_squad_range CHECK (min_squad_size >= 1 AND max_squad_size >= min_squad_size),
  CONSTRAINT chk_ts_balls_per_over CHECK (balls_per_over BETWEEN 4 AND 8)
);

CREATE TRIGGER trg_tournament_settings_updated_at
  BEFORE UPDATE ON public.tournament_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Auto-create default settings row when a tournament is created
CREATE OR REPLACE FUNCTION public.handle_new_tournament()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.tournament_settings (tournament_id)
  VALUES (NEW.id)
  ON CONFLICT (tournament_id) DO NOTHING;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_tournaments_create_settings
  AFTER INSERT ON public.tournaments
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_tournament();

-- ============================================================================
-- 9. tournament_user_roles (tournament-scoped RBAC)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.tournament_user_roles (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id UUID NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  user_id       UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  role_id       UUID NOT NULL REFERENCES public.roles(id) ON DELETE RESTRICT,
  permissions   JSONB NOT NULL DEFAULT '{}'::jsonb,
  assigned_by   UUID REFERENCES public.users(id) ON DELETE SET NULL,
  assigned_at   TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  UNIQUE (tournament_id, user_id, role_id)
);

CREATE INDEX IF NOT EXISTS idx_tur_tournament ON public.tournament_user_roles(tournament_id);
CREATE INDEX IF NOT EXISTS idx_tur_user ON public.tournament_user_roles(user_id);

-- Tournament RBAC helper functions
CREATE OR REPLACE FUNCTION public.has_tournament_role(
  p_tournament_id UUID,
  p_role public.role_code,
  p_user_id UUID DEFAULT auth.uid()
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_super_admin(p_user_id)
    OR EXISTS (
      SELECT 1
      FROM public.tournament_user_roles tur
      JOIN public.roles r ON r.id = tur.role_id
      WHERE tur.tournament_id = p_tournament_id
        AND tur.user_id = p_user_id
        AND r.code = p_role
    );
$$;

CREATE OR REPLACE FUNCTION public.is_tournament_admin(
  p_tournament_id UUID,
  p_user_id UUID DEFAULT auth.uid()
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_super_admin(p_user_id)
    OR public.has_tournament_role(p_tournament_id, 'tournament_admin', p_user_id);
$$;

-- ============================================================================
-- 10. players (central player identity — NEVER duplicated per tournament)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.players (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  player_code      TEXT NOT NULL UNIQUE,
  user_id          UUID UNIQUE REFERENCES public.users(id) ON DELETE SET NULL,
  primary_email    CITEXT UNIQUE,
  primary_phone    TEXT UNIQUE,
  full_name        TEXT NOT NULL,
  normalized_name  TEXT GENERATED ALWAYS AS (lower(regexp_replace(btrim(full_name), '\s+', ' ', 'g'))) STORED,
  date_of_birth    DATE,
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_by       UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT chk_players_full_name_nonempty CHECK (btrim(full_name) <> ''),
  CONSTRAINT chk_players_code_nonempty CHECK (btrim(player_code) <> '')
);

CREATE INDEX IF NOT EXISTS idx_players_normalized_name_trgm
  ON public.players USING gin (normalized_name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_players_dob ON public.players(date_of_birth);
CREATE INDEX IF NOT EXISTS idx_players_user_id ON public.players(user_id);

-- Sequence for human-readable player codes (CRIC-00001)
CREATE SEQUENCE IF NOT EXISTS public.player_code_seq START WITH 1001;

CREATE OR REPLACE FUNCTION public.generate_player_code()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.player_code IS NULL OR btrim(NEW.player_code) = '' THEN
    NEW.player_code := 'CRIC-' || lpad(nextval('public.player_code_seq')::text, 5, '0');
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_players_code
  BEFORE INSERT ON public.players
  FOR EACH ROW EXECUTE FUNCTION public.generate_player_code();

CREATE TRIGGER trg_players_updated_at
  BEFORE UPDATE ON public.players
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 11. player_profiles
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.player_profiles (
  player_id            UUID PRIMARY KEY REFERENCES public.players(id) ON DELETE CASCADE,
  avatar_url           TEXT,
  jersey_number        INTEGER,
  specialization       public.player_specialization NOT NULL DEFAULT 'all_rounder',
  batting_style        public.batting_style NOT NULL DEFAULT 'right_hand_bat',
  bowling_style        public.bowling_style NOT NULL DEFAULT 'none',
  preferred_position   TEXT,
  city                 TEXT,
  state                TEXT,
  country              TEXT NOT NULL DEFAULT 'India',
  is_overseas          BOOLEAN NOT NULL DEFAULT FALSE,
  height_cm            INTEGER,
  bio                  TEXT,
  emergency_contact    TEXT,
  default_base_price_paise BIGINT NOT NULL DEFAULT 10000000, -- ₹1,00,000
  created_at           TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT chk_pp_jersey CHECK (jersey_number IS NULL OR jersey_number BETWEEN 0 AND 999),
  CONSTRAINT chk_pp_height CHECK (height_cm IS NULL OR height_cm BETWEEN 100 AND 250),
  CONSTRAINT chk_pp_base_price CHECK (default_base_price_paise >= 0)
);

CREATE INDEX IF NOT EXISTS idx_player_profiles_spec ON public.player_profiles(specialization);

CREATE TRIGGER trg_player_profiles_updated_at
  BEFORE UPDATE ON public.player_profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 12. tournament_registrations (per-tournament approval workflow)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.tournament_registrations (
  id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id            UUID NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  player_id                UUID NOT NULL REFERENCES public.players(id) ON DELETE RESTRICT,
  status                   public.registration_status NOT NULL DEFAULT 'pending',
  source                   public.registration_source NOT NULL DEFAULT 'self',
  requested_base_price_paise BIGINT NOT NULL DEFAULT 10000000,
  approved_base_price_paise  BIGINT,
  playing_role_snapshot    public.player_specialization NOT NULL DEFAULT 'all_rounder',
  notes                    TEXT,
  rejection_reason         TEXT,
  status_history           JSONB NOT NULL DEFAULT '[]'::jsonb,
  submitted_by             UUID REFERENCES public.users(id) ON DELETE SET NULL,
  reviewed_by              UUID REFERENCES public.users(id) ON DELETE SET NULL,
  reviewed_at              TIMESTAMPTZ,
  created_at               TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  UNIQUE (tournament_id, player_id),
  CONSTRAINT chk_tr_requested_price CHECK (requested_base_price_paise >= 0),
  CONSTRAINT chk_tr_approved_price CHECK (approved_base_price_paise IS NULL OR approved_base_price_paise >= 0)
);

CREATE INDEX IF NOT EXISTS idx_tr_tournament_status ON public.tournament_registrations(tournament_id, status);
CREATE INDEX IF NOT EXISTS idx_tr_player ON public.tournament_registrations(player_id);

-- Track registration status history automatically
CREATE OR REPLACE FUNCTION public.track_registration_status_history()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_entry JSONB;
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.status_history := jsonb_build_array(
      jsonb_build_object(
        'from', NULL,
        'to', NEW.status,
        'at', timezone('utc', now()),
        'by', auth.uid(),
        'source', NEW.source
      )
    );
  ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
    v_entry := jsonb_build_object(
      'from', OLD.status,
      'to', NEW.status,
      'at', timezone('utc', now()),
      'by', COALESCE(NEW.reviewed_by, auth.uid()),
      'reason', NEW.rejection_reason
    );
    NEW.status_history := COALESCE(OLD.status_history, '[]'::jsonb) || v_entry;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_tr_status_history
  BEFORE INSERT OR UPDATE ON public.tournament_registrations
  FOR EACH ROW EXECUTE FUNCTION public.track_registration_status_history();

CREATE TRIGGER trg_tr_updated_at
  BEFORE UPDATE ON public.tournament_registrations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 13. teams (global franchise/club identity reusable across tournaments)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.teams (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name            TEXT NOT NULL,
  short_code      TEXT NOT NULL,
  slug            TEXT NOT NULL UNIQUE,
  logo_url        TEXT,
  primary_color   TEXT NOT NULL DEFAULT '#0F172A',
  secondary_color TEXT NOT NULL DEFAULT '#16A34A',
  home_city       TEXT,
  owner_name      TEXT,
  is_active       BOOLEAN NOT NULL DEFAULT TRUE,
  created_by      UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT chk_teams_short_code CHECK (char_length(btrim(short_code)) BETWEEN 2 AND 6)
);

CREATE TRIGGER trg_teams_updated_at
  BEFORE UPDATE ON public.teams
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 14. tournament_teams (independent team entry, purse, captain per tournament)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.tournament_teams (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id         UUID NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  team_id               UUID NOT NULL REFERENCES public.teams(id) ON DELETE RESTRICT,
  captain_user_id       UUID REFERENCES public.users(id) ON DELETE SET NULL,
  captain_player_id     UUID REFERENCES public.players(id) ON DELETE SET NULL,
  initial_purse_paise   BIGINT NOT NULL DEFAULT 0,
  remaining_purse_paise BIGINT NOT NULL DEFAULT 0,
  spent_purse_paise     BIGINT NOT NULL DEFAULT 0,
  min_squad_size        INTEGER NOT NULL DEFAULT 11,
  max_squad_size        INTEGER NOT NULL DEFAULT 18,
  is_active             BOOLEAN NOT NULL DEFAULT TRUE,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  UNIQUE (tournament_id, team_id),
  CONSTRAINT chk_tt_initial_purse CHECK (initial_purse_paise >= 0),
  CONSTRAINT chk_tt_remaining_purse CHECK (remaining_purse_paise >= 0),
  CONSTRAINT chk_tt_spent_purse CHECK (spent_purse_paise >= 0),
  CONSTRAINT chk_tt_squad_bounds CHECK (min_squad_size >= 1 AND max_squad_size >= min_squad_size)
);

CREATE INDEX IF NOT EXISTS idx_tt_tournament ON public.tournament_teams(tournament_id);
CREATE INDEX IF NOT EXISTS idx_tt_captain_user ON public.tournament_teams(captain_user_id);

CREATE TRIGGER trg_tournament_teams_updated_at
  BEFORE UPDATE ON public.tournament_teams
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.is_captain_of_team(
  p_tournament_team_id UUID,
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
    FROM public.tournament_teams tt
    WHERE tt.id = p_tournament_team_id
      AND tt.captain_user_id = p_user_id
      AND tt.is_active = TRUE
  );
$$;

-- ============================================================================
-- 15. team_members (squad roster per tournament team)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.team_members (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id        UUID NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  tournament_team_id   UUID NOT NULL REFERENCES public.tournament_teams(id) ON DELETE CASCADE,
  player_id            UUID NOT NULL REFERENCES public.players(id) ON DELETE RESTRICT,
  registration_id      UUID REFERENCES public.tournament_registrations(id) ON DELETE SET NULL,
  squad_role           public.squad_member_role NOT NULL DEFAULT 'player',
  jersey_number        INTEGER,
  acquired_price_paise BIGINT NOT NULL DEFAULT 0,
  acquired_via         TEXT NOT NULL DEFAULT 'auction', -- auction | captain_retention | direct_assign
  is_active            BOOLEAN NOT NULL DEFAULT TRUE,
  joined_at            TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  UNIQUE (tournament_id, player_id),
  CONSTRAINT chk_tm_price_nonneg CHECK (acquired_price_paise >= 0),
  CONSTRAINT chk_tm_jersey CHECK (jersey_number IS NULL OR jersey_number BETWEEN 0 AND 999)
);

CREATE INDEX IF NOT EXISTS idx_tm_team ON public.team_members(tournament_team_id);
CREATE INDEX IF NOT EXISTS idx_tm_player ON public.team_members(player_id);

-- Enforce that team_members.tournament_id matches tournament_teams.tournament_id
CREATE OR REPLACE FUNCTION public.enforce_team_member_integrity()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_team_tournament_id UUID;
  v_reg_status public.registration_status;
  v_reg_tournament_id UUID;
  v_reg_player_id UUID;
BEGIN
  SELECT tournament_id INTO v_team_tournament_id
  FROM public.tournament_teams
  WHERE id = NEW.tournament_team_id;

  IF v_team_tournament_id IS NULL THEN
    RAISE EXCEPTION 'Referenced tournament_team % does not exist.', NEW.tournament_team_id;
  END IF;

  IF NEW.tournament_id <> v_team_tournament_id THEN
    RAISE EXCEPTION 'team_members.tournament_id (%) must match tournament_teams.tournament_id (%).',
      NEW.tournament_id, v_team_tournament_id;
  END IF;

  IF NEW.registration_id IS NOT NULL THEN
    SELECT status, tournament_id, player_id
      INTO v_reg_status, v_reg_tournament_id, v_reg_player_id
    FROM public.tournament_registrations
    WHERE id = NEW.registration_id;

    IF v_reg_tournament_id <> NEW.tournament_id OR v_reg_player_id <> NEW.player_id THEN
      RAISE EXCEPTION 'Registration does not match tournament/player for team member.';
    END IF;

    IF v_reg_status <> 'approved' THEN
      RAISE EXCEPTION 'Player registration must be approved before joining a squad (current status: %).', v_reg_status;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_team_members_integrity
  BEFORE INSERT OR UPDATE ON public.team_members
  FOR EACH ROW EXECUTE FUNCTION public.enforce_team_member_integrity();

CREATE TRIGGER trg_team_members_updated_at
  BEFORE UPDATE ON public.team_members
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- Duplicate Player Detection RPC
-- ============================================================================

CREATE OR REPLACE FUNCTION public.detect_duplicate_players(
  p_full_name     TEXT,
  p_email         TEXT DEFAULT NULL,
  p_phone         TEXT DEFAULT NULL,
  p_date_of_birth DATE DEFAULT NULL,
  p_limit         INTEGER DEFAULT 10
)
RETURNS TABLE (
  player_id       UUID,
  player_code     TEXT,
  full_name       TEXT,
  primary_email   TEXT,
  primary_phone   TEXT,
  date_of_birth   DATE,
  match_score     REAL,
  match_reasons   TEXT[]
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_norm_name TEXT := lower(regexp_replace(btrim(COALESCE(p_full_name, '')), '\s+', ' ', 'g'));
  v_email TEXT := NULLIF(lower(btrim(COALESCE(p_email, ''))), '');
  v_phone TEXT := NULLIF(regexp_replace(COALESCE(p_phone, ''), '\D', '', 'g'), '');
BEGIN
  RETURN QUERY
  SELECT
    p.id,
    p.player_code,
    p.full_name,
    p.primary_email::text,
    p.primary_phone,
    p.date_of_birth,
    GREATEST(
      CASE WHEN v_email IS NOT NULL AND lower(p.primary_email::text) = v_email THEN 1.0 ELSE 0.0 END,
      CASE WHEN v_phone IS NOT NULL AND regexp_replace(COALESCE(p.primary_phone, ''), '\D', '', 'g') = v_phone THEN 1.0 ELSE 0.0 END,
      CASE WHEN v_norm_name <> '' THEN similarity(p.normalized_name, v_norm_name) ELSE 0.0 END
    )::real AS match_score,
    array_remove(ARRAY[
      CASE WHEN v_email IS NOT NULL AND lower(p.primary_email::text) = v_email THEN 'exact_email' END,
      CASE WHEN v_phone IS NOT NULL AND regexp_replace(COALESCE(p.primary_phone, ''), '\D', '', 'g') = v_phone THEN 'exact_phone' END,
      CASE WHEN p_date_of_birth IS NOT NULL AND p.date_of_birth = p_date_of_birth THEN 'same_dob' END,
      CASE WHEN v_norm_name <> '' AND similarity(p.normalized_name, v_norm_name) >= 0.45 THEN 'similar_name' END
    ], NULL) AS match_reasons
  FROM public.players p
  WHERE
    (v_email IS NOT NULL AND lower(p.primary_email::text) = v_email)
    OR (v_phone IS NOT NULL AND regexp_replace(COALESCE(p.primary_phone, ''), '\D', '', 'g') = v_phone)
    OR (v_norm_name <> '' AND similarity(p.normalized_name, v_norm_name) >= 0.45)
  ORDER BY match_score DESC, p.created_at ASC
  LIMIT LEAST(GREATEST(p_limit, 1), 25);
END;
$$;
