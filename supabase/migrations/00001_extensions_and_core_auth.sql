-- ============================================================================
-- Migration 00001: Extensions, Enums, Core Identity, RBAC & Audit Logs
-- Multi-Tournament Cricket Management Platform (CricArena)
-- ============================================================================

-- Extensions
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS citext;

-- Ensure auth schema exists for standalone PostgreSQL verification environments.
-- On Supabase, auth schema already exists and these statements are no-ops.
CREATE SCHEMA IF NOT EXISTS auth;

-- ============================================================================
-- Domain Enums
-- ============================================================================

DO $$ BEGIN
  CREATE TYPE public.role_code AS ENUM (
    'super_admin',
    'tournament_admin',
    'captain',
    'player',
    'scorer',
    'public_viewer'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.account_status AS ENUM (
    'active',
    'suspended',
    'pending_verification',
    'deactivated'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.tournament_format AS ENUM (
    't10',
    't20',
    'odi',
    'test',
    'custom'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.tournament_status AS ENUM (
    'draft',
    'registration_open',
    'registration_closed',
    'auction_scheduled',
    'auction_live',
    'upcoming',
    'live',
    'completed',
    'archived',
    'cancelled'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.registration_status AS ENUM (
    'pending',
    'approved',
    'rejected',
    'withdrawn'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.registration_source AS ENUM (
    'self',
    'admin',
    'import'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.player_specialization AS ENUM (
    'batsman',
    'bowler',
    'all_rounder',
    'wicket_keeper'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.batting_style AS ENUM (
    'right_hand_bat',
    'left_hand_bat'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.bowling_style AS ENUM (
    'right_arm_fast',
    'right_arm_medium',
    'right_arm_off_spin',
    'right_arm_leg_spin',
    'left_arm_fast',
    'left_arm_medium',
    'left_arm_orthodox',
    'left_arm_chinaman',
    'none'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.auction_session_status AS ENUM (
    'draft',
    'scheduled',
    'live',
    'paused',
    'completed',
    'cancelled'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.auction_player_status AS ENUM (
    'pending',
    'bidding',
    'sold',
    'unsold',
    'withdrawn'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.auction_outcome AS ENUM (
    'sold',
    'unsold',
    'withdrawn',
    'manual_sold',
    'manual_unsold'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.purse_transaction_type AS ENUM (
    'initial_allocation',
    'player_purchase',
    'purchase_reversal',
    'manual_credit',
    'manual_debit'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.match_status AS ENUM (
    'scheduled',
    'toss_done',
    'live',
    'innings_break',
    'super_over',
    'completed',
    'tied',
    'no_result',
    'abandoned',
    'cancelled'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.match_stage AS ENUM (
    'league',
    'qualifier_1',
    'eliminator',
    'qualifier_2',
    'quarter_final',
    'semi_final',
    'final',
    'exhibition'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.innings_type AS ENUM (
    'regular',
    'super_over'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.innings_status AS ENUM (
    'not_started',
    'in_progress',
    'completed',
    'declared',
    'forfeited'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.toss_decision AS ENUM (
    'bat',
    'bowl'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.extra_type AS ENUM (
    'wide',
    'no_ball',
    'bye',
    'leg_bye',
    'penalty'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.dismissal_type AS ENUM (
    'bowled',
    'caught',
    'caught_and_bowled',
    'lbw',
    'run_out',
    'stumped',
    'hit_wicket',
    'retired_hurt',
    'retired_out',
    'obstructing_field',
    'timed_out',
    'hit_ball_twice'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.squad_member_role AS ENUM (
    'player',
    'captain',
    'vice_captain',
    'wicket_keeper'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ============================================================================
-- Utility Trigger Functions
-- ============================================================================

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := timezone('utc', now());
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.prevent_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Table % is immutable; % operations are prohibited.', TG_TABLE_NAME, TG_OP
    USING ERRCODE = '55000';
END;
$$;

-- ============================================================================
-- 1. users (application identity synced 1:1 with auth.users)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.users (
  id              UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email           CITEXT NOT NULL UNIQUE,
  phone           TEXT UNIQUE,
  status          public.account_status NOT NULL DEFAULT 'active',
  email_verified  BOOLEAN NOT NULL DEFAULT FALSE,
  last_sign_in_at TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_users_status ON public.users(status);

CREATE TRIGGER trg_users_updated_at
  BEFORE UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 2. user_profiles
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.user_profiles (
  user_id       UUID PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  full_name     TEXT NOT NULL,
  display_name  TEXT,
  avatar_url    TEXT,
  city          TEXT,
  state         TEXT,
  country       TEXT NOT NULL DEFAULT 'India',
  bio           TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT chk_user_profiles_full_name_nonempty CHECK (btrim(full_name) <> '')
);

CREATE TRIGGER trg_user_profiles_updated_at
  BEFORE UPDATE ON public.user_profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 3. roles
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.roles (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code        public.role_code NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  description TEXT NOT NULL,
  is_global   BOOLEAN NOT NULL DEFAULT FALSE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

-- ============================================================================
-- 4. user_roles (global role assignments)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.user_roles (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  role_id     UUID NOT NULL REFERENCES public.roles(id) ON DELETE RESTRICT,
  assigned_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  UNIQUE (user_id, role_id)
);

CREATE INDEX IF NOT EXISTS idx_user_roles_user_id ON public.user_roles(user_id);
CREATE INDEX IF NOT EXISTS idx_user_roles_role_id ON public.user_roles(role_id);

-- ============================================================================
-- 5. audit_logs (immutable system-wide audit trail)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  tournament_id UUID, -- FK attached in migration 00002 once tournaments table exists
  entity_type   TEXT NOT NULL,
  entity_id     UUID,
  action        TEXT NOT NULL,
  old_values    JSONB,
  new_values    JSONB,
  metadata      JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip_address    INET,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT chk_audit_entity_nonempty CHECK (btrim(entity_type) <> ''),
  CONSTRAINT chk_audit_action_nonempty CHECK (btrim(action) <> '')
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON public.audit_logs(actor_user_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_tournament ON public.audit_logs(tournament_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON public.audit_logs(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON public.audit_logs(created_at DESC);

CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_mutation();

-- ============================================================================
-- Audit Helper Function
-- ============================================================================

CREATE OR REPLACE FUNCTION public.write_audit_log(
  p_action        TEXT,
  p_entity_type   TEXT,
  p_entity_id     UUID DEFAULT NULL,
  p_tournament_id UUID DEFAULT NULL,
  p_old_values    JSONB DEFAULT NULL,
  p_new_values    JSONB DEFAULT NULL,
  p_metadata      JSONB DEFAULT '{}'::jsonb,
  p_actor_id      UUID DEFAULT auth.uid()
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID;
BEGIN
  INSERT INTO public.audit_logs (
    actor_user_id,
    tournament_id,
    entity_type,
    entity_id,
    action,
    old_values,
    new_values,
    metadata
  ) VALUES (
    p_actor_id,
    p_tournament_id,
    p_entity_type,
    p_entity_id,
    p_action,
    p_old_values,
    p_new_values,
    COALESCE(p_metadata, '{}'::jsonb)
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

-- ============================================================================
-- Global Authorization Helper
-- ============================================================================

CREATE OR REPLACE FUNCTION public.is_super_admin(p_user_id UUID DEFAULT auth.uid())
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.roles r ON r.id = ur.role_id
    WHERE ur.user_id = p_user_id
      AND r.code = 'super_admin'
  );
$$;

CREATE OR REPLACE FUNCTION public.has_global_role(
  p_role public.role_code,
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
    FROM public.user_roles ur
    JOIN public.roles r ON r.id = ur.role_id
    WHERE ur.user_id = p_user_id
      AND r.code = p_role
  );
$$;

-- ============================================================================
-- Sync Trigger: auth.users -> public.users + public.user_profiles
-- ============================================================================

CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_viewer_role_id UUID;
  v_full_name TEXT;
BEGIN
  v_full_name := COALESCE(
    NULLIF(btrim(NEW.raw_user_meta_data ->> 'full_name'), ''),
    split_part(NEW.email::text, '@', 1)
  );

  INSERT INTO public.users (id, email, phone, email_verified)
  VALUES (
    NEW.id,
    NEW.email,
    NULLIF(btrim(COALESCE(NEW.phone, '')), ''),
    (NEW.email_confirmed_at IS NOT NULL)
  )
  ON CONFLICT (id) DO UPDATE
    SET email = EXCLUDED.email,
        phone = COALESCE(EXCLUDED.phone, public.users.phone),
        email_verified = EXCLUDED.email_verified,
        updated_at = timezone('utc', now());

  INSERT INTO public.user_profiles (user_id, full_name, display_name)
  VALUES (NEW.id, v_full_name, v_full_name)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT id INTO v_viewer_role_id FROM public.roles WHERE code = 'public_viewer';
  IF v_viewer_role_id IS NOT NULL THEN
    INSERT INTO public.user_roles (user_id, role_id)
    VALUES (NEW.id, v_viewer_role_id)
    ON CONFLICT (user_id, role_id) DO NOTHING;
  END IF;

  RETURN NEW;
END;
$$;

-- Attach trigger on auth.users if it exists (always true on Supabase)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'auth' AND table_name = 'users'
  ) THEN
    DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
    CREATE TRIGGER on_auth_user_created
      AFTER INSERT ON auth.users
      FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();
  END IF;
END $$;

-- Seed canonical roles immediately so auth triggers & FKs always work
INSERT INTO public.roles (code, name, description, is_global)
VALUES
  ('super_admin', 'Global Super Admin', 'Complete platform access across all tournaments, users, and configurations.', TRUE),
  ('tournament_admin', 'Tournament Admin', 'Manage assigned tournaments, registrations, teams, auctions, and matches.', FALSE),
  ('captain', 'Team Captain', 'Participate in live auctions, inspect team purse, and manage assigned squad.', FALSE),
  ('player', 'Player', 'Maintain player profile, self-register for tournaments, and view personal statistics.', FALSE),
  ('scorer', 'Match Scorer', 'Record and correct ball-by-ball scoring for assigned matches.', FALSE),
  ('public_viewer', 'Public Viewer', 'View published tournaments, live matches, scorecards, fixtures, and leaderboards.', TRUE)
ON CONFLICT (code) DO NOTHING;
