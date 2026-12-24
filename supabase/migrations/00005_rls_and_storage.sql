-- ============================================================================
-- Migration 00005: Row-Level Security (RLS), Storage Buckets & Realtime
-- Multi-Tournament Cricket Management Platform (CricArena)
-- ============================================================================

-- ============================================================================
-- Enable RLS on ALL 35 Public Tables
-- ============================================================================

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seasons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tournaments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tournament_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tournament_user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.players ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.player_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tournament_registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tournament_teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auction_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auction_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auction_players ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auction_bids ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auction_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purse_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.match_innings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_batting ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_extras ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_wickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.match_adjustments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.match_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.player_match_batting_stats ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.player_match_bowling_stats ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.player_match_fielding_stats ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.player_tournament_stats ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.player_career_stats ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tournament_points_table ENABLE ROW LEVEL SECURITY;

-- Helper: can caller view a given tournament?
CREATE OR REPLACE FUNCTION public.can_view_tournament(p_tournament_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.tournaments t
    WHERE t.id = p_tournament_id
      AND (
        t.is_published = TRUE
        OR public.is_super_admin(auth.uid())
        OR public.has_tournament_role(p_tournament_id, 'tournament_admin', auth.uid())
        OR public.has_tournament_role(p_tournament_id, 'scorer', auth.uid())
        OR public.has_tournament_role(p_tournament_id, 'captain', auth.uid())
        OR EXISTS (
          SELECT 1 FROM public.tournament_teams tt
          WHERE tt.tournament_id = p_tournament_id
            AND tt.captain_user_id = auth.uid()
        )
        OR EXISTS (
          SELECT 1 FROM public.tournament_registrations tr
          JOIN public.players p ON p.id = tr.player_id
          WHERE tr.tournament_id = p_tournament_id
            AND p.user_id = auth.uid()
        )
      )
  );
$$;

-- ============================================================================
-- Identity & RBAC Policies
-- ============================================================================

-- users
CREATE POLICY users_select_self_or_admin ON public.users
  FOR SELECT USING (id = auth.uid() OR public.is_super_admin());

CREATE POLICY users_update_self_or_admin ON public.users
  FOR UPDATE USING (id = auth.uid() OR public.is_super_admin())
  WITH CHECK (id = auth.uid() OR public.is_super_admin());

-- user_profiles
CREATE POLICY user_profiles_select_auth_or_self ON public.user_profiles
  FOR SELECT USING (auth.uid() IS NOT NULL OR user_id = auth.uid());

CREATE POLICY user_profiles_update_self_or_admin ON public.user_profiles
  FOR UPDATE USING (user_id = auth.uid() OR public.is_super_admin())
  WITH CHECK (user_id = auth.uid() OR public.is_super_admin());

CREATE POLICY user_profiles_insert_self_or_admin ON public.user_profiles
  FOR INSERT WITH CHECK (user_id = auth.uid() OR public.is_super_admin());

-- roles (reference table readable by all)
CREATE POLICY roles_select_all ON public.roles
  FOR SELECT USING (TRUE);

CREATE POLICY roles_manage_super_admin ON public.roles
  FOR ALL USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

-- user_roles
CREATE POLICY user_roles_select_self_or_admin ON public.user_roles
  FOR SELECT USING (user_id = auth.uid() OR public.is_super_admin());

CREATE POLICY user_roles_manage_super_admin ON public.user_roles
  FOR ALL USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

-- tournament_user_roles
CREATE POLICY tur_select_scoped ON public.tournament_user_roles
  FOR SELECT USING (user_id = auth.uid() OR public.is_tournament_admin(tournament_id));

CREATE POLICY tur_manage_admin ON public.tournament_user_roles
  FOR ALL USING (public.is_super_admin() OR public.is_tournament_admin(tournament_id))
  WITH CHECK (public.is_super_admin() OR public.is_tournament_admin(tournament_id));

-- audit_logs (read-only for admins; writes go through SECURITY DEFINER helper)
CREATE POLICY audit_logs_select_admin ON public.audit_logs
  FOR SELECT USING (
    public.is_super_admin()
    OR (tournament_id IS NOT NULL AND public.is_tournament_admin(tournament_id))
  );

-- ============================================================================
-- Seasons & Tournaments Policies
-- ============================================================================

CREATE POLICY seasons_select_all ON public.seasons
  FOR SELECT USING (TRUE);

CREATE POLICY seasons_manage_super_admin ON public.seasons
  FOR ALL USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

CREATE POLICY tournaments_select_visible ON public.tournaments
  FOR SELECT USING (public.can_view_tournament(id));

CREATE POLICY tournaments_insert_super_admin ON public.tournaments
  FOR INSERT WITH CHECK (public.is_super_admin());

CREATE POLICY tournaments_update_admin ON public.tournaments
  FOR UPDATE USING (public.is_tournament_admin(id))
  WITH CHECK (public.is_tournament_admin(id));

CREATE POLICY tournaments_delete_super_admin ON public.tournaments
  FOR DELETE USING (public.is_super_admin());

CREATE POLICY tournament_settings_select_visible ON public.tournament_settings
  FOR SELECT USING (public.can_view_tournament(tournament_id));

CREATE POLICY tournament_settings_manage_admin ON public.tournament_settings
  FOR ALL USING (public.is_tournament_admin(tournament_id))
  WITH CHECK (public.is_tournament_admin(tournament_id));

-- ============================================================================
-- Players & Registrations Policies
-- ============================================================================

-- Public viewers can see basic player profiles for published leaderboards/scorecards.
-- Sensitive contact fields should be projected via views/server queries for non-admins.
CREATE POLICY players_select_all ON public.players
  FOR SELECT USING (TRUE);

CREATE POLICY players_insert_self_or_admin ON public.players
  FOR INSERT WITH CHECK (public.is_super_admin() OR user_id = auth.uid());

CREATE POLICY players_update_owner_or_admin ON public.players
  FOR UPDATE USING (public.is_super_admin() OR user_id = auth.uid())
  WITH CHECK (public.is_super_admin() OR user_id = auth.uid());

CREATE POLICY player_profiles_select_all ON public.player_profiles
  FOR SELECT USING (TRUE);

CREATE POLICY player_profiles_write_owner_or_admin ON public.player_profiles
  FOR ALL USING (
    public.is_super_admin()
    OR EXISTS (SELECT 1 FROM public.players p WHERE p.id = player_id AND p.user_id = auth.uid())
  )
  WITH CHECK (
    public.is_super_admin()
    OR EXISTS (SELECT 1 FROM public.players p WHERE p.id = player_id AND p.user_id = auth.uid())
  );

-- tournament_registrations
CREATE POLICY tr_select_scoped ON public.tournament_registrations
  FOR SELECT USING (
    public.is_tournament_admin(tournament_id)
    OR EXISTS (SELECT 1 FROM public.players p WHERE p.id = player_id AND p.user_id = auth.uid())
    OR (status = 'approved' AND public.can_view_tournament(tournament_id))
  );

-- Players may self-register ONLY as 'pending' (no self-approval bypass!)
CREATE POLICY tr_insert_self_pending_or_admin ON public.tournament_registrations
  FOR INSERT WITH CHECK (
    public.is_tournament_admin(tournament_id)
    OR (
      status = 'pending'
      AND source = 'self'
      AND EXISTS (SELECT 1 FROM public.players p WHERE p.id = player_id AND p.user_id = auth.uid())
    )
  );

CREATE POLICY tr_update_admin_only ON public.tournament_registrations
  FOR UPDATE USING (public.is_tournament_admin(tournament_id))
  WITH CHECK (public.is_tournament_admin(tournament_id));

CREATE POLICY tr_delete_super_admin ON public.tournament_registrations
  FOR DELETE USING (public.is_super_admin());

-- ============================================================================
-- Teams & Squads Policies
-- ============================================================================

CREATE POLICY teams_select_all ON public.teams
  FOR SELECT USING (TRUE);

CREATE POLICY teams_manage_super_admin ON public.teams
  FOR ALL USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

CREATE POLICY tt_select_visible ON public.tournament_teams
  FOR SELECT USING (public.can_view_tournament(tournament_id));

CREATE POLICY tt_manage_admin ON public.tournament_teams
  FOR ALL USING (public.is_tournament_admin(tournament_id))
  WITH CHECK (public.is_tournament_admin(tournament_id));

CREATE POLICY tm_select_visible ON public.team_members
  FOR SELECT USING (public.can_view_tournament(tournament_id));

CREATE POLICY tm_manage_admin ON public.team_members
  FOR ALL USING (public.is_tournament_admin(tournament_id))
  WITH CHECK (public.is_tournament_admin(tournament_id));

-- ============================================================================
-- Auctions & Purse Ledger Policies
-- NOTE: Direct client INSERT/UPDATE/DELETE into auction_bids, auction_results,
-- and purse_transactions is INTENTIONALLY DENIED. All writes MUST execute
-- through atomic SECURITY DEFINER RPC functions!
-- ============================================================================

CREATE POLICY as_select_visible ON public.auction_sessions
  FOR SELECT USING (public.can_view_tournament(tournament_id));

CREATE POLICY as_manage_admin ON public.auction_sessions
  FOR ALL USING (public.is_tournament_admin(tournament_id))
  WITH CHECK (public.is_tournament_admin(tournament_id));

CREATE POLICY aset_select_visible ON public.auction_settings
  FOR SELECT USING (
    EXISTS (SELECT 1 FROM public.auction_sessions s WHERE s.id = auction_session_id AND public.can_view_tournament(s.tournament_id))
  );

CREATE POLICY aset_manage_admin ON public.auction_settings
  FOR ALL USING (
    EXISTS (SELECT 1 FROM public.auction_sessions s WHERE s.id = auction_session_id AND public.is_tournament_admin(s.tournament_id))
  )
  WITH CHECK (
    EXISTS (SELECT 1 FROM public.auction_sessions s WHERE s.id = auction_session_id AND public.is_tournament_admin(s.tournament_id))
  );

CREATE POLICY ap_select_visible ON public.auction_players
  FOR SELECT USING (public.can_view_tournament(tournament_id));

CREATE POLICY ap_manage_admin ON public.auction_players
  FOR ALL USING (public.is_tournament_admin(tournament_id))
  WITH CHECK (public.is_tournament_admin(tournament_id));

CREATE POLICY ab_select_visible ON public.auction_bids
  FOR SELECT USING (public.can_view_tournament(tournament_id));

CREATE POLICY ar_select_visible ON public.auction_results
  FOR SELECT USING (public.can_view_tournament(tournament_id));

-- Purse transactions visible to tournament admins and that team's captain
CREATE POLICY pt_select_scoped ON public.purse_transactions
  FOR SELECT USING (
    public.is_tournament_admin(tournament_id)
    OR public.is_captain_of_team(tournament_team_id)
  );

-- ============================================================================
-- Matches, Scoring & Derived Stats Policies
-- ============================================================================

CREATE POLICY matches_select_visible ON public.matches
  FOR SELECT USING (
    (is_published = TRUE AND public.can_view_tournament(tournament_id))
    OR public.is_scorer_for_match(id)
  );

CREATE POLICY matches_manage_admin ON public.matches
  FOR ALL USING (public.is_tournament_admin(tournament_id))
  WITH CHECK (public.is_tournament_admin(tournament_id));

CREATE POLICY mi_select_visible ON public.match_innings
  FOR SELECT USING (public.can_view_tournament(tournament_id) OR public.is_scorer_for_match(match_id));

CREATE POLICY mi_manage_scorer_or_admin ON public.match_innings
  FOR ALL USING (public.is_scorer_for_match(match_id))
  WITH CHECK (public.is_scorer_for_match(match_id));

CREATE POLICY del_select_visible ON public.deliveries
  FOR SELECT USING (
    EXISTS (SELECT 1 FROM public.matches m WHERE m.id = match_id AND (public.can_view_tournament(m.tournament_id) OR public.is_scorer_for_match(m.id)))
  );

CREATE POLICY db_select_visible ON public.delivery_batting
  FOR SELECT USING (
    EXISTS (SELECT 1 FROM public.deliveries d JOIN public.matches m ON m.id = d.match_id WHERE d.id = delivery_id AND (public.can_view_tournament(m.tournament_id) OR public.is_scorer_for_match(m.id)))
  );

CREATE POLICY de_select_visible ON public.delivery_extras
  FOR SELECT USING (
    EXISTS (SELECT 1 FROM public.deliveries d JOIN public.matches m ON m.id = d.match_id WHERE d.id = delivery_id AND (public.can_view_tournament(m.tournament_id) OR public.is_scorer_for_match(m.id)))
  );

CREATE POLICY dw_select_visible ON public.delivery_wickets
  FOR SELECT USING (
    EXISTS (SELECT 1 FROM public.deliveries d JOIN public.matches m ON m.id = d.match_id WHERE d.id = delivery_id AND (public.can_view_tournament(m.tournament_id) OR public.is_scorer_for_match(m.id)))
  );

CREATE POLICY ma_select_scoped ON public.match_adjustments
  FOR SELECT USING (public.is_scorer_for_match(match_id) OR EXISTS (SELECT 1 FROM public.matches m WHERE m.id = match_id AND public.can_view_tournament(m.tournament_id)));

CREATE POLICY ma_insert_scorer ON public.match_adjustments
  FOR INSERT WITH CHECK (public.is_scorer_for_match(match_id));

CREATE POLICY me_select_visible ON public.match_events
  FOR SELECT USING (EXISTS (SELECT 1 FROM public.matches m WHERE m.id = match_id AND (public.can_view_tournament(m.tournament_id) OR public.is_scorer_for_match(m.id))));

-- Derived statistics tables: readable publicly for published tournaments; writable ONLY via SECURITY DEFINER RPCs
CREATE POLICY pmbs_select_visible ON public.player_match_batting_stats
  FOR SELECT USING (public.can_view_tournament(tournament_id));

CREATE POLICY pmbw_select_visible ON public.player_match_bowling_stats
  FOR SELECT USING (public.can_view_tournament(tournament_id));

CREATE POLICY pmfs_select_visible ON public.player_match_fielding_stats
  FOR SELECT USING (public.can_view_tournament(tournament_id));

CREATE POLICY pts_select_visible ON public.player_tournament_stats
  FOR SELECT USING (public.can_view_tournament(tournament_id));

CREATE POLICY pcs_select_all ON public.player_career_stats
  FOR SELECT USING (TRUE);

CREATE POLICY tpt_select_visible ON public.tournament_points_table
  FOR SELECT USING (public.can_view_tournament(tournament_id));

-- ============================================================================
-- Supabase Storage Buckets & Policies (skipped safely if storage schema absent)
-- ============================================================================

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'storage' AND table_name = 'buckets') THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES
      ('player-avatars', 'player-avatars', TRUE, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp']),
      ('team-logos', 'team-logos', TRUE, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml']),
      ('tournament-banners', 'tournament-banners', TRUE, 10485760, ARRAY['image/jpeg', 'image/png', 'image/webp']),
      ('documents', 'documents', FALSE, 10485760, ARRAY['application/pdf', 'image/jpeg', 'image/png'])
    ON CONFLICT (id) DO NOTHING;

    DROP POLICY IF EXISTS "public_read_media" ON storage.objects;
    CREATE POLICY "public_read_media" ON storage.objects
      FOR SELECT USING (bucket_id IN ('player-avatars', 'team-logos', 'tournament-banners'));

    DROP POLICY IF EXISTS "auth_upload_player_avatars" ON storage.objects;
    CREATE POLICY "auth_upload_player_avatars" ON storage.objects
      FOR INSERT WITH CHECK (
        bucket_id = 'player-avatars'
        AND auth.uid() IS NOT NULL
        AND (storage.foldername(name))[1] = auth.uid()::text
      );

    DROP POLICY IF EXISTS "admin_manage_tournament_media" ON storage.objects;
    CREATE POLICY "admin_manage_tournament_media" ON storage.objects
      FOR ALL USING (
        bucket_id IN ('team-logos', 'tournament-banners', 'documents')
        AND public.is_super_admin()
      )
      WITH CHECK (
        bucket_id IN ('team-logos', 'tournament-banners', 'documents')
        AND public.is_super_admin()
      );
  END IF;
END $$;

-- ============================================================================
-- Supabase Realtime Publication (for Live Auctions & Live Ball-by-Ball Scores)
-- ============================================================================

DO $$
DECLARE
  v_table TEXT;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH v_table IN ARRAY ARRAY[
      'auction_sessions',
      'auction_players',
      'auction_bids',
      'auction_results',
      'matches',
      'match_innings',
      'deliveries',
      'tournament_points_table'
    ]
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
