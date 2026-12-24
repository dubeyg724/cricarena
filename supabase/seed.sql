-- ============================================================================
-- Seed Data: Realistic Multi-Season, Multi-Tournament Cricket Demo Dataset
-- Currency: INR stored strictly as integer paise (1 INR = 100 paise)
-- NOTE: Intended for local development / staging verification.
-- ============================================================================

DO $$
DECLARE
  -- Deterministic UUIDs for repeatable seeding
  v_super_admin_id UUID := '10000000-0000-4000-8000-000000000001';
  v_t_admin_id     UUID := '10000000-0000-4000-8000-000000000002';
  v_cap_a_id       UUID := '10000000-0000-4000-8000-000000000003';
  v_cap_b_id       UUID := '10000000-0000-4000-8000-000000000004';
  v_scorer_id      UUID := '10000000-0000-4000-8000-000000000005';
  v_player_user_id UUID := '10000000-0000-4000-8000-000000000006';

  v_season_2025    UUID := '20000000-0000-4000-8000-000000000001';
  v_season_2026    UUID := '20000000-0000-4000-8000-000000000002';

  v_t_mpl26        UUID := '30000000-0000-4000-8000-000000000001';
  v_t_dcl26        UUID := '30000000-0000-4000-8000-000000000002';

  v_team_titans    UUID := '40000000-0000-4000-8000-000000000001';
  v_team_royals    UUID := '40000000-0000-4000-8000-000000000002';
  v_team_strikers  UUID := '40000000-0000-4000-8000-000000000003';
  v_team_warriors  UUID := '40000000-0000-4000-8000-000000000004';

  v_tt_titans      UUID := '50000000-0000-4000-8000-000000000001';
  v_tt_royals      UUID := '50000000-0000-4000-8000-000000000002';
  v_tt_strikers    UUID := '50000000-0000-4000-8000-000000000003';
  v_tt_warriors    UUID := '50000000-0000-4000-8000-000000000004';

  v_p1 UUID := '60000000-0000-4000-8000-000000000001'; -- Aarav Sharma
  v_p2 UUID := '60000000-0000-4000-8000-000000000002'; -- Rohan Verma
  v_p3 UUID := '60000000-0000-4000-8000-000000000003'; -- Vikram Nair
  v_p4 UUID := '60000000-0000-4000-8000-000000000004'; -- Kabir Patel
  v_p5 UUID := '60000000-0000-4000-8000-000000000005'; -- Devansh Iyer
  v_p6 UUID := '60000000-0000-4000-8000-000000000006'; -- Siddharth Rao

  v_reg1 UUID := '70000000-0000-4000-8000-000000000001';
  v_reg2 UUID := '70000000-0000-4000-8000-000000000002';
  v_reg3 UUID := '70000000-0000-4000-8000-000000000003';
  v_reg4 UUID := '70000000-0000-4000-8000-000000000004';
  v_reg5 UUID := '70000000-0000-4000-8000-000000000005';
  v_reg6 UUID := '70000000-0000-4000-8000-000000000006';

  v_auction_mpl UUID := '80000000-0000-4000-8000-000000000001';
  v_lot_1       UUID := '81000000-0000-4000-8000-000000000001';
  v_lot_2       UUID := '81000000-0000-4000-8000-000000000002';

  v_match_1 UUID := '90000000-0000-4000-8000-000000000001';
  v_inn_1   UUID := '91000000-0000-4000-8000-000000000001';
  v_inn_2   UUID := '91000000-0000-4000-8000-000000000002';

  v_role_super UUID;
  v_role_tadmin UUID;
  v_role_cap UUID;
  v_role_scorer UUID;
  v_role_player UUID;
BEGIN
  -- 1. Create auth.users stubs (on real Supabase, skip or insert carefully)
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'auth' AND table_name = 'users') THEN
    INSERT INTO auth.users (id, email, raw_user_meta_data, email_confirmed_at)
    VALUES
      (v_super_admin_id, 'admin@cricarena.in', '{"full_name":"Arjun Mehta"}'::jsonb, now()),
      (v_t_admin_id, 'tadmin@cricarena.in', '{"full_name":"Priya Deshmukh"}'::jsonb, now()),
      (v_cap_a_id, 'captain.titans@cricarena.in', '{"full_name":"Aarav Sharma"}'::jsonb, now()),
      (v_cap_b_id, 'captain.royals@cricarena.in', '{"full_name":"Rohan Verma"}'::jsonb, now()),
      (v_scorer_id, 'scorer@cricarena.in', '{"full_name":"Karan Joshi"}'::jsonb, now()),
      (v_player_user_id, 'kabir.patel@cricarena.in', '{"full_name":"Kabir Patel"}'::jsonb, now())
    ON CONFLICT (id) DO NOTHING;
  END IF;

  -- Ensure public.users/profiles exist even if auth trigger wasn't attached before insert
  INSERT INTO public.users (id, email, email_verified) VALUES
    (v_super_admin_id, 'admin@cricarena.in', TRUE),
    (v_t_admin_id, 'tadmin@cricarena.in', TRUE),
    (v_cap_a_id, 'captain.titans@cricarena.in', TRUE),
    (v_cap_b_id, 'captain.royals@cricarena.in', TRUE),
    (v_scorer_id, 'scorer@cricarena.in', TRUE),
    (v_player_user_id, 'kabir.patel@cricarena.in', TRUE)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.user_profiles (user_id, full_name, display_name, city, state) VALUES
    (v_super_admin_id, 'Arjun Mehta', 'Arjun M.', 'Mumbai', 'Maharashtra'),
    (v_t_admin_id, 'Priya Deshmukh', 'Priya D.', 'Pune', 'Maharashtra'),
    (v_cap_a_id, 'Aarav Sharma', 'Aarav', 'Mumbai', 'Maharashtra'),
    (v_cap_b_id, 'Rohan Verma', 'Rohan', 'Jaipur', 'Rajasthan'),
    (v_scorer_id, 'Karan Joshi', 'Karan', 'Bengaluru', 'Karnataka'),
    (v_player_user_id, 'Kabir Patel', 'Kabir', 'Ahmedabad', 'Gujarat')
  ON CONFLICT (user_id) DO NOTHING;

  SELECT id INTO v_role_super FROM public.roles WHERE code = 'super_admin';
  SELECT id INTO v_role_tadmin FROM public.roles WHERE code = 'tournament_admin';
  SELECT id INTO v_role_cap FROM public.roles WHERE code = 'captain';
  SELECT id INTO v_role_scorer FROM public.roles WHERE code = 'scorer';
  SELECT id INTO v_role_player FROM public.roles WHERE code = 'player';

  INSERT INTO public.user_roles (user_id, role_id) VALUES
    (v_super_admin_id, v_role_super),
    (v_player_user_id, v_role_player)
  ON CONFLICT (user_id, role_id) DO NOTHING;

  -- 2. Seasons
  INSERT INTO public.seasons (id, name, slug, year, start_date, end_date, is_active, created_by) VALUES
    (v_season_2025, '2025 Cricket Season', 'season-2025', 2025, '2025-01-01', '2025-12-31', FALSE, v_super_admin_id),
    (v_season_2026, '2026 Cricket Season', 'season-2026', 2026, '2026-01-01', '2026-12-31', TRUE, v_super_admin_id)
  ON CONFLICT (id) DO NOTHING;

  -- 3. Tournaments (independent configs)
  INSERT INTO public.tournaments (
    id, season_id, name, short_name, slug, season_label, format, overs_per_innings,
    status, city, venue_summary, start_date, end_date, is_published, created_by
  ) VALUES
    (v_t_mpl26, v_season_2026, 'Mumbai Premier League 2026', 'MPL 2026', 'mpl-2026', 'Season 4 · 2026',
     't20', 20, 'live', 'Mumbai', 'Wankhede & DY Patil Stadium', '2026-04-01', '2026-05-15', TRUE, v_super_admin_id),
    (v_t_dcl26, v_season_2026, 'Deccan Champions League 2026', 'DCL 2026', 'dcl-2026', 'Season 2 · 2026',
     't10', 10, 'registration_open', 'Pune', 'MCA International Stadium', '2026-06-01', '2026-06-25', TRUE, v_super_admin_id)
  ON CONFLICT (id) DO NOTHING;

  UPDATE public.tournament_settings
  SET default_initial_purse_paise = 5000000000, -- ₹5,00,00,000 (5 Crore)
      default_base_price_paise = 20000000,      -- ₹2,00,000 (2 Lakh)
      default_bid_increment_paise = 5000000,    -- ₹50,000
      min_squad_size = 11,
      max_squad_size = 16
  WHERE tournament_id = v_t_mpl26;

  INSERT INTO public.tournament_user_roles (tournament_id, user_id, role_id, assigned_by) VALUES
    (v_t_mpl26, v_t_admin_id, v_role_tadmin, v_super_admin_id),
    (v_t_mpl26, v_cap_a_id, v_role_cap, v_super_admin_id),
    (v_t_mpl26, v_cap_b_id, v_role_cap, v_super_admin_id),
    (v_t_mpl26, v_scorer_id, v_role_scorer, v_super_admin_id)
  ON CONFLICT (tournament_id, user_id, role_id) DO NOTHING;

  -- 4. Central Players (ZERO duplication across tournaments!)
  INSERT INTO public.players (id, player_code, user_id, primary_email, primary_phone, full_name, date_of_birth, created_by) VALUES
    (v_p1, 'CRIC-00001', v_cap_a_id, 'captain.titans@cricarena.in', '+919820000001', 'Aarav Sharma', '1997-03-14', v_super_admin_id),
    (v_p2, 'CRIC-00002', v_cap_b_id, 'captain.royals@cricarena.in', '+919820000002', 'Rohan Verma', '1996-08-22', v_super_admin_id),
    (v_p3, 'CRIC-00003', NULL, 'vikram.nair@cricarena.in', '+919820000003', 'Vikram Nair', '1999-01-10', v_super_admin_id),
    (v_p4, 'CRIC-00004', v_player_user_id, 'kabir.patel@cricarena.in', '+919820000004', 'Kabir Patel', '2001-11-04', v_super_admin_id),
    (v_p5, 'CRIC-00005', NULL, 'devansh.iyer@cricarena.in', '+919820000005', 'Devansh Iyer', '1998-05-19', v_super_admin_id),
    (v_p6, 'CRIC-00006', NULL, 'siddharth.rao@cricarena.in', '+919820000006', 'Siddharth Rao', '2000-07-30', v_super_admin_id)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.player_profiles (player_id, jersey_number, specialization, batting_style, bowling_style, city, state, default_base_price_paise) VALUES
    (v_p1, 18, 'batsman', 'right_hand_bat', 'right_arm_off_spin', 'Mumbai', 'Maharashtra', 100000000),
    (v_p2, 7, 'all_rounder', 'left_hand_bat', 'left_arm_orthodox', 'Jaipur', 'Rajasthan', 80000000),
    (v_p3, 93, 'bowler', 'right_hand_bat', 'right_arm_fast', 'Kochi', 'Kerala', 60000000),
    (v_p4, 45, 'wicket_keeper', 'right_hand_bat', 'none', 'Ahmedabad', 'Gujarat', 40000000),
    (v_p5, 21, 'all_rounder', 'right_hand_bat', 'right_arm_medium', 'Chennai', 'Tamil Nadu', 50000000),
    (v_p6, 11, 'bowler', 'left_hand_bat', 'right_arm_leg_spin', 'Hyderabad', 'Telangana', 30000000)
  ON CONFLICT (player_id) DO NOTHING;

  -- 5. Registrations (same player joins BOTH MPL 2026 and DCL 2026 without duplicating player record!)
  INSERT INTO public.tournament_registrations (
    id, tournament_id, player_id, status, source, requested_base_price_paise, approved_base_price_paise, playing_role_snapshot, submitted_by, reviewed_by, reviewed_at
  ) VALUES
    (v_reg1, v_t_mpl26, v_p1, 'approved', 'admin', 100000000, 100000000, 'batsman', v_super_admin_id, v_super_admin_id, now()),
    (v_reg2, v_t_mpl26, v_p2, 'approved', 'admin', 80000000, 80000000, 'all_rounder', v_super_admin_id, v_super_admin_id, now()),
    (v_reg3, v_t_mpl26, v_p3, 'approved', 'admin', 60000000, 60000000, 'bowler', v_super_admin_id, v_super_admin_id, now()),
    (v_reg4, v_t_mpl26, v_p4, 'approved', 'self', 40000000, 40000000, 'wicket_keeper', v_player_user_id, v_t_admin_id, now()),
    (v_reg5, v_t_mpl26, v_p5, 'approved', 'admin', 50000000, 50000000, 'all_rounder', v_super_admin_id, v_super_admin_id, now()),
    (v_reg6, v_t_dcl26, v_p4, 'pending', 'self', 30000000, NULL, 'wicket_keeper', v_player_user_id, NULL, NULL)
  ON CONFLICT (id) DO NOTHING;

  -- 6. Franchises & Tournament Teams
  INSERT INTO public.teams (id, name, short_code, slug, primary_color, secondary_color, home_city, owner_name) VALUES
    (v_team_titans, 'Mumbai Titans', 'MT', 'mumbai-titans', '#0B1F3A', '#10B981', 'Mumbai', 'Titan Sports Pvt Ltd'),
    (v_team_royals, 'Rajputana Royals', 'RR', 'rajputana-royals', '#1E3A8A', '#F59E0B', 'Jaipur', 'Royal Arena Ventures'),
    (v_team_strikers, 'Deccan Strikers', 'DS', 'deccan-strikers', '#0F172A', '#22C55E', 'Hyderabad', 'Deccan Cricket Club'),
    (v_team_warriors, 'Malabar Warriors', 'MW', 'malabar-warriors', '#064E3B', '#34D399', 'Kochi', 'Coastal Athletics')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.tournament_teams (
    id, tournament_id, team_id, captain_user_id, captain_player_id,
    initial_purse_paise, remaining_purse_paise, spent_purse_paise, min_squad_size, max_squad_size
  ) VALUES
    (v_tt_titans, v_t_mpl26, v_team_titans, v_cap_a_id, v_p1, 5000000000, 5000000000, 0, 11, 16),
    (v_tt_royals, v_t_mpl26, v_team_royals, v_cap_b_id, v_p2, 5000000000, 5000000000, 0, 11, 16),
    (v_tt_strikers, v_t_mpl26, v_team_strikers, NULL, NULL, 5000000000, 5000000000, 0, 11, 16),
    (v_tt_warriors, v_t_mpl26, v_team_warriors, NULL, NULL, 5000000000, 5000000000, 0, 11, 16)
  ON CONFLICT (id) DO NOTHING;

  -- Immutable initial purse transactions
  INSERT INTO public.purse_transactions (tournament_id, tournament_team_id, transaction_type, amount_delta_paise, balance_after_paise, reference_note, created_by)
  SELECT v_t_mpl26, id, 'initial_allocation', 5000000000, 5000000000, 'MPL 2026 initial purse allocation (₹5 Cr)', v_super_admin_id
  FROM public.tournament_teams
  WHERE tournament_id = v_t_mpl26
    AND NOT EXISTS (
      SELECT 1 FROM public.purse_transactions pt
      WHERE pt.tournament_team_id = public.tournament_teams.id
        AND pt.transaction_type = 'initial_allocation'
    );

  -- Squad retainers
  INSERT INTO public.team_members (tournament_id, tournament_team_id, player_id, registration_id, squad_role, jersey_number, acquired_price_paise, acquired_via) VALUES
    (v_t_mpl26, v_tt_titans, v_p1, v_reg1, 'captain', 18, 0, 'captain_retention'),
    (v_t_mpl26, v_tt_titans, v_p3, v_reg3, 'player', 93, 0, 'direct_assign'),
    (v_t_mpl26, v_tt_royals, v_p2, v_reg2, 'captain', 7, 0, 'captain_retention'),
    (v_t_mpl26, v_tt_royals, v_p4, v_reg4, 'wicket_keeper', 45, 0, 'direct_assign')
  ON CONFLICT (tournament_id, player_id) DO NOTHING;

  -- 7. Sample Auction Session (live configuration ready for bidding)
  INSERT INTO public.auction_sessions (id, tournament_id, name, description, status, scheduled_start_at, started_at, created_by)
  VALUES (v_auction_mpl, v_t_mpl26, 'MPL 2026 Live Mega Auction', 'Main franchise auction with ₹50,000 fixed increment.', 'live', now() - interval '1 hour', now() - interval '30 minutes', v_super_admin_id)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.auction_settings (
    auction_session_id, initial_purse_paise, fixed_bid_increment_paise,
    min_squad_size, max_squad_size, timer_seconds, anti_snipe_extend_seconds,
    participating_team_ids, updated_by
  ) VALUES (
    v_auction_mpl, 5000000000, 5000000,
    11, 16, 30, 10,
    ARRAY[v_tt_titans, v_tt_royals, v_tt_strikers, v_tt_warriors],
    v_super_admin_id
  )
  ON CONFLICT (auction_session_id) DO NOTHING;

  INSERT INTO public.auction_players (
    id, auction_session_id, tournament_id, player_id, registration_id,
    lot_number, set_name, base_price_paise, status, lot_started_at, lot_ends_at
  ) VALUES
    (v_lot_1, v_auction_mpl, v_t_mpl26, v_p5, v_reg5, 1, 'Marquee All-Rounders', 50000000, 'bidding', now(), now() + interval '15 minutes')
  ON CONFLICT (id) DO NOTHING;

  UPDATE public.auction_sessions SET current_lot_player_id = v_lot_1 WHERE id = v_auction_mpl;

  -- 8. Sample Completed Match & Deliveries (with full recalculation!)
  INSERT INTO public.matches (
    id, tournament_id, match_number, stage, title,
    home_team_id, away_team_id, venue, city, scheduled_at,
    overs_per_innings, balls_per_over, status,
    toss_winner_team_id, toss_decision, winner_team_id,
    result_summary, win_margin_runs, assigned_scorer_user_id, created_by, completed_at
  ) VALUES (
    v_match_1, v_t_mpl26, 1, 'league', 'Mumbai Titans vs Rajputana Royals',
    v_tt_titans, v_tt_royals, 'Wankhede Stadium', 'Mumbai', now() - interval '2 days',
    20, 6, 'completed',
    v_tt_titans, 'bat', v_tt_titans,
    'Mumbai Titans won by 6 runs', 6, v_scorer_id, v_super_admin_id, now() - interval '1 day'
  )
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.match_innings (
    id, match_id, tournament_id, innings_number, innings_type,
    batting_team_id, bowling_team_id, status, max_overs
  ) VALUES
    (v_inn_1, v_match_1, v_t_mpl26, 1, 'regular', v_tt_titans, v_tt_royals, 'completed', 20),
    (v_inn_2, v_match_1, v_t_mpl26, 2, 'regular', v_tt_royals, v_tt_titans, 'completed', 20)
  ON CONFLICT (id) DO NOTHING;

  -- Only insert sample deliveries if none exist yet for match 1
  IF NOT EXISTS (SELECT 1 FROM public.deliveries WHERE match_id = v_match_1) THEN
    -- Innings 1: Titans 18/0 in 1.0 over (Aarav Sharma 14*, Vikram Nair 3*, 1 wide)
    INSERT INTO public.deliveries (id, match_id, match_innings_id, sequence_no, over_number, ball_in_over, bowler_id, striker_id, non_striker_id, is_legal_delivery, runs_off_bat, extras_runs, total_runs, is_boundary_four, is_boundary_six, commentary, recorded_by)
    VALUES
      ('92000000-0000-4000-8000-000000000001', v_match_1, v_inn_1, 1, 0, 1, v_p2, v_p1, v_p3, TRUE, 4, 0, 4, TRUE, FALSE, 'Crisp cover drive for four.', v_scorer_id),
      ('92000000-0000-4000-8000-000000000002', v_match_1, v_inn_1, 2, 0, 2, v_p2, v_p1, v_p3, TRUE, 6, 0, 6, FALSE, TRUE, 'Lofted cleanly over long-on!', v_scorer_id),
      ('92000000-0000-4000-8000-000000000003', v_match_1, v_inn_1, 3, 0, 2, v_p2, v_p1, v_p3, FALSE, 0, 1, 1, FALSE, FALSE, 'Wide down the leg side.', v_scorer_id),
      ('92000000-0000-4000-8000-000000000004', v_match_1, v_inn_1, 4, 0, 3, v_p2, v_p1, v_p3, TRUE, 4, 0, 4, TRUE, FALSE, 'Timed through mid-wicket.', v_scorer_id),
      ('92000000-0000-4000-8000-000000000005', v_match_1, v_inn_1, 5, 0, 4, v_p2, v_p1, v_p3, TRUE, 0, 0, 0, FALSE, FALSE, 'Solid defence.', v_scorer_id),
      ('92000000-0000-4000-8000-000000000006', v_match_1, v_inn_1, 6, 0, 5, v_p2, v_p1, v_p3, TRUE, 0, 0, 0, FALSE, FALSE, 'Beaten outside off.', v_scorer_id),
      ('92000000-0000-4000-8000-000000000007', v_match_1, v_inn_1, 7, 0, 6, v_p2, v_p1, v_p3, TRUE, 3, 0, 3, FALSE, FALSE, 'Three run cleanly to deep point.', v_scorer_id);

    INSERT INTO public.delivery_batting (delivery_id, batsman_id, runs_scored, balls_faced, is_four, is_six, strike_rotated) VALUES
      ('92000000-0000-4000-8000-000000000001', v_p1, 4, 1, TRUE, FALSE, FALSE),
      ('92000000-0000-4000-8000-000000000002', v_p1, 6, 1, FALSE, TRUE, FALSE),
      ('92000000-0000-4000-8000-000000000003', v_p1, 0, 0, FALSE, FALSE, FALSE),
      ('92000000-0000-4000-8000-000000000004', v_p1, 4, 1, TRUE, FALSE, FALSE),
      ('92000000-0000-4000-8000-000000000005', v_p1, 0, 1, FALSE, FALSE, FALSE),
      ('92000000-0000-4000-8000-000000000006', v_p1, 0, 1, FALSE, FALSE, FALSE),
      ('92000000-0000-4000-8000-000000000007', v_p1, 3, 1, FALSE, FALSE, TRUE);

    INSERT INTO public.delivery_extras (delivery_id, extra_type, runs) VALUES
      ('92000000-0000-4000-8000-000000000003', 'wide', 1);

    -- Innings 2: Royals 12/1 in 1.0 over (Rohan Verma 8, caught by Vikram Nair c&b; Kabir Patel 4*)
    INSERT INTO public.deliveries (id, match_id, match_innings_id, sequence_no, over_number, ball_in_over, bowler_id, striker_id, non_striker_id, is_legal_delivery, runs_off_bat, extras_runs, total_runs, is_boundary_four, is_boundary_six, commentary, recorded_by)
    VALUES
      ('92000000-0000-4000-8000-000000000101', v_match_1, v_inn_2, 1, 0, 1, v_p3, v_p2, v_p4, TRUE, 4, 0, 4, TRUE, FALSE, 'Pulled to square leg boundary.', v_scorer_id),
      ('92000000-0000-4000-8000-000000000102', v_match_1, v_inn_2, 2, 0, 2, v_p3, v_p2, v_p4, TRUE, 4, 0, 4, TRUE, FALSE, 'Slashed past backward point.', v_scorer_id),
      ('92000000-0000-4000-8000-000000000103', v_match_1, v_inn_2, 3, 0, 3, v_p3, v_p2, v_p4, TRUE, 0, 0, 0, FALSE, FALSE, 'WICKET! Caught at slip by Aarav.', v_scorer_id),
      ('92000000-0000-4000-8000-000000000104', v_match_1, v_inn_2, 4, 0, 4, v_p3, v_p4, v_p2, TRUE, 0, 0, 0, FALSE, FALSE, 'Good length dot ball.', v_scorer_id),
      ('92000000-0000-4000-8000-000000000105', v_match_1, v_inn_2, 5, 0, 5, v_p3, v_p4, v_p2, TRUE, 4, 0, 4, TRUE, FALSE, 'Driven cleanly down the ground.', v_scorer_id),
      ('92000000-0000-4000-8000-000000000106', v_match_1, v_inn_2, 6, 0, 6, v_p3, v_p4, v_p2, TRUE, 0, 0, 0, FALSE, FALSE, 'Yorker dug out.', v_scorer_id);

    INSERT INTO public.delivery_batting (delivery_id, batsman_id, runs_scored, balls_faced, is_four, is_six, strike_rotated) VALUES
      ('92000000-0000-4000-8000-000000000101', v_p2, 4, 1, TRUE, FALSE, FALSE),
      ('92000000-0000-4000-8000-000000000102', v_p2, 4, 1, TRUE, FALSE, FALSE),
      ('92000000-0000-4000-8000-000000000103', v_p2, 0, 1, FALSE, FALSE, FALSE),
      ('92000000-0000-4000-8000-000000000104', v_p4, 0, 1, FALSE, FALSE, FALSE),
      ('92000000-0000-4000-8000-000000000105', v_p4, 4, 1, TRUE, FALSE, FALSE),
      ('92000000-0000-4000-8000-000000000106', v_p4, 0, 1, FALSE, FALSE, FALSE);

    INSERT INTO public.delivery_wickets (delivery_id, dismissed_player_id, bowler_id, fielder_id, dismissal_type, is_credited_to_bowler, dismissal_text) VALUES
      ('92000000-0000-4000-8000-000000000103', v_p2, v_p3, v_p1, 'caught', TRUE, 'c Aarav Sharma b Vikram Nair');

    UPDATE public.match_innings SET target_runs = 19 WHERE id = v_inn_2;
  END IF;

  -- Deterministically compute all match, tournament, career stats and points table
  PERFORM public.recalculate_match_stats(v_match_1, TRUE);
END $$;
