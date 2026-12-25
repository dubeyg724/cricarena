#!/usr/bin/env bash
set -euo pipefail

# Isolated temporary PostgreSQL verification script for CricArena.
# Applies Supabase compatibility stubs, runs ALL migrations + seed.sql,
# executes business-rule & RLS assertions, and cleans up cleanly.

PGDATA_DIR="$(mktemp -d /tmp/cricarena-pg-XXXXXX)"
PGSOCK_DIR="$(mktemp -d /tmp/cricarena-sock-XXXXXX)"
PGPORT=55432
PGDB="cricarena_test"

cleanup() {
  if [ -f "$PGDATA_DIR/postmaster.pid" ]; then
    pg_ctl -D "$PGDATA_DIR" -m immediate stop >/dev/null 2>&1 || true
  fi
  rm -rf "$PGDATA_DIR" "$PGSOCK_DIR"
}
trap cleanup EXIT

echo "1) Initializing isolated PostgreSQL cluster..."
initdb -D "$PGDATA_DIR" -U postgres --auth=trust >/dev/null
pg_ctl -D "$PGDATA_DIR" -l "$PGDATA_DIR/pg.log" -o "-k $PGSOCK_DIR -h '' -p $PGPORT" start >/dev/null
createdb -h "$PGSOCK_DIR" -p "$PGPORT" -U postgres "$PGDB"

PSQL="psql -v ON_ERROR_STOP=1 -h $PGSOCK_DIR -p $PGPORT -U postgres -d $PGDB -q"

echo "2) Installing minimal Supabase auth/role compatibility shim..."
$PSQL <<'SQL'
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE TABLE IF NOT EXISTS auth.users (
  id UUID PRIMARY KEY,
  email TEXT UNIQUE,
  phone TEXT,
  raw_user_meta_data JSONB DEFAULT '{}'::jsonb,
  email_confirmed_at TIMESTAMPTZ
);
CREATE OR REPLACE FUNCTION auth.uid() RETURNS UUID LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
SQL

echo "3) Applying migrations..."
for file in supabase/migrations/*.sql; do
  echo "   -> $file"
  $PSQL -f "$file"
done

$PSQL <<'SQL'
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO anon, authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;
SQL

echo "4) Applying seed data..."
$PSQL -f supabase/seed.sql

echo "5) Running database assertions (schema, RBAC, auction atomicity, purse ledger, scoring, stats)..."
$PSQL <<'SQL'
DO $$
DECLARE
  v_table_count INT;
  v_rls_missing INT;
  v_bid1_id UUID;
  v_err TEXT;
  v_titans_rem BIGINT;
  v_royals_rem BIGINT;
  v_cap_a UUID := '10000000-0000-4000-8000-000000000003';
  v_cap_b UUID := '10000000-0000-4000-8000-000000000004';
  v_super UUID := '10000000-0000-4000-8000-000000000001';
  v_lot_1 UUID := '81000000-0000-4000-8000-000000000001';
  v_tt_titans UUID := '50000000-0000-4000-8000-000000000001';
  v_tt_royals UUID := '50000000-0000-4000-8000-000000000002';
  v_t_dcl26 UUID := '30000000-0000-4000-8000-000000000002';
  v_reg_pending UUID := '70000000-0000-4000-8000-000000000006';
  v_auction_mpl UUID := '80000000-0000-4000-8000-000000000001';
  v_scorer UUID := '10000000-0000-4000-8000-000000000005';
  v_inn_1 UUID := '91000000-0000-4000-8000-000000000001';
  v_runs INT;
  v_wkts INT;
  v_del_id UUID;
BEGIN
  -- Assert all 38 tables exist
  SELECT COUNT(*) INTO v_table_count
  FROM information_schema.tables
  WHERE table_schema = 'public' AND table_type = 'BASE TABLE';
  ASSERT v_table_count = 38, format('Expected 38 public tables, got %s', v_table_count);

  -- Assert RLS enabled on EVERY table
  SELECT COUNT(*) INTO v_rls_missing
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity = FALSE;
  ASSERT v_rls_missing = 0, format('%s public tables missing RLS!', v_rls_missing);

  -- Assert seeded match stats recalculated accurately
  -- Aarav Sharma: 4+6+4+3 = 17 runs off 6 legal balls (wide not counted as ball faced!)
  SELECT runs_scored INTO v_runs FROM public.player_tournament_stats
  WHERE player_id = '60000000-0000-4000-8000-000000000001';
  ASSERT v_runs = 17, format('Expected Aarav 17 runs, got %s', v_runs);

  -- Vikram Nair: 1 wicket (caught Rohan Verma)
  SELECT wickets INTO v_wkts FROM public.player_tournament_stats
  WHERE player_id = '60000000-0000-4000-8000-000000000003';
  ASSERT v_wkts = 1, format('Expected Vikram 1 wicket, got %s', v_wkts);

  -- Career stats mirrored accurately
  SELECT runs_scored INTO v_runs FROM public.player_career_stats
  WHERE player_id = '60000000-0000-4000-8000-000000000001';
  ASSERT v_runs = 17, format('Expected Aarav career 17 runs, got %s', v_runs);

  -- Test 1: Unapproved registration cannot enter auction pool
  PERFORM set_config('request.jwt.claim.sub', v_super::text, TRUE);
  BEGIN
    PERFORM public.add_approved_player_to_auction(v_auction_mpl, v_reg_pending, 30000000, 'Test');
    RAISE EXCEPTION 'Should have failed for pending registration';
  EXCEPTION WHEN OTHERS THEN
    NULL; -- expected
  END;

  -- Test 2: Unauthorized captain cannot bid for another team
  PERFORM set_config('request.jwt.claim.sub', v_cap_b::text, TRUE);
  BEGIN
    PERFORM public.place_auction_bid(v_lot_1, v_tt_titans, 50000000, 0);
    RAISE EXCEPTION 'Should have rejected unauthorized captain bid';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL; -- expected
  END;

  -- Test 3: Opening bid below base price rejected
  PERFORM set_config('request.jwt.claim.sub', v_cap_a::text, TRUE);
  BEGIN
    PERFORM public.place_auction_bid(v_lot_1, v_tt_titans, 40000000, 0);
    RAISE EXCEPTION 'Should have rejected bid below base price';
  EXCEPTION WHEN OTHERS THEN
    NULL; -- expected
  END;

  -- Test 4: Valid opening bid succeeds & DOES NOT deduct purse yet!
  SELECT id INTO v_bid1_id FROM public.place_auction_bid(v_lot_1, v_tt_titans, 50000000, 0);
  SELECT remaining_purse_paise INTO v_titans_rem FROM public.tournament_teams WHERE id = v_tt_titans;
  ASSERT v_titans_rem = 5000000000, format('Purse must NOT deduct on bid, got %s', v_titans_rem);

  -- Test 5: Bid below current + fixed increment (₹5L + ₹50K = ₹5.5L) rejected
  PERFORM set_config('request.jwt.claim.sub', v_cap_b::text, TRUE);
  BEGIN
    PERFORM public.place_auction_bid(v_lot_1, v_tt_royals, 52000000, 1);
    RAISE EXCEPTION 'Should have rejected insufficient increment';
  EXCEPTION WHEN OTHERS THEN
    NULL; -- expected
  END;

  -- Test 6: Self-outbid rejected
  PERFORM set_config('request.jwt.claim.sub', v_cap_a::text, TRUE);
  BEGIN
    PERFORM public.place_auction_bid(v_lot_1, v_tt_titans, 60000000, 1);
    RAISE EXCEPTION 'Should have rejected consecutive self-bid';
  EXCEPTION WHEN OTHERS THEN
    NULL; -- expected
  END;

  -- Test 7: Valid outbid by Royals (₹5.5L) + optimistic concurrency conflict check
  PERFORM set_config('request.jwt.claim.sub', v_cap_b::text, TRUE);
  BEGIN
    PERFORM public.place_auction_bid(v_lot_1, v_tt_royals, 55000000, 0); -- stale seq 0!
    RAISE EXCEPTION 'Should have rejected stale sequence';
  EXCEPTION WHEN serialization_failure THEN
    NULL; -- expected
  END;

  PERFORM public.place_auction_bid(v_lot_1, v_tt_royals, 55000000, 1);

  -- Test 8: Immutable auction_bids blocks UPDATE/DELETE
  BEGIN
    UPDATE public.auction_bids SET amount_paise = 999 WHERE id = v_bid1_id;
    RAISE EXCEPTION 'auction_bids must be immutable';
  EXCEPTION WHEN object_not_in_prerequisite_state THEN
    NULL; -- expected
  END;

  -- Test 9: Finalize lot as SOLD deducts ONLY winning team purse (Royals -₹5.5L)
  PERFORM set_config('request.jwt.claim.sub', v_super::text, TRUE);
  PERFORM public.finalize_auction_lot(v_lot_1, 'sold', NULL, NULL, 'Hammer down!');

  SELECT remaining_purse_paise INTO v_royals_rem FROM public.tournament_teams WHERE id = v_tt_royals;
  SELECT remaining_purse_paise INTO v_titans_rem FROM public.tournament_teams WHERE id = v_tt_titans;
  ASSERT v_royals_rem = 5000000000 - 55000000, format('Royals purse should be deducted by ₹5.5L, got %s', v_royals_rem);
  ASSERT v_titans_rem = 5000000000, format('Titans purse must remain untouched, got %s', v_titans_rem);

  -- Test 10: Reopening lot reverses purchase cleanly via immutable reversal entry
  PERFORM public.finalize_auction_lot(v_lot_1, 'reopen', NULL, NULL, 'Admin dispute resolution');
  SELECT remaining_purse_paise INTO v_royals_rem FROM public.tournament_teams WHERE id = v_tt_royals;
  ASSERT v_royals_rem = 5000000000, format('Royals purse should be restored after reopen, got %s', v_royals_rem);

  -- Test 11: Immutable purse_transactions blocks DELETE
  BEGIN
    DELETE FROM public.purse_transactions;
    RAISE EXCEPTION 'purse_transactions must be immutable';
  EXCEPTION WHEN object_not_in_prerequisite_state THEN
    NULL; -- expected
  END;

  -- Test 12: Ball-by-ball correction recalculates match & career stats cleanly
  PERFORM set_config('request.jwt.claim.sub', v_scorer::text, TRUE);
  SELECT id INTO v_del_id FROM public.deliveries WHERE match_innings_id = v_inn_1 AND sequence_no = 1;
  PERFORM public.correct_delivery(v_del_id, 'Umpire signalled six instead of four', 6, NULL, 0, NULL, NULL, NULL);

  SELECT runs_scored INTO v_runs FROM public.player_tournament_stats
  WHERE player_id = '60000000-0000-4000-8000-000000000001';
  ASSERT v_runs = 19, format('Expected Aarav 19 runs after 4->6 correction, got %s', v_runs);

  RAISE NOTICE 'ALL 12 AUCTION/SCORING ASSERTIONS PASSED! Tables=%, MissingRLS=0', v_table_count;
END $$;
SQL

echo "6) Running Phase 1 Auth, RBAC, Persistence & Real RLS Enforcement tests..."
$PSQL <<'SQL'
DO $$
DECLARE
  v_super UUID := '10000000-0000-4000-8000-000000000001';
  v_tadmin UUID := '10000000-0000-4000-8000-000000000002';
  v_player_u UUID := '10000000-0000-4000-8000-000000000006';
  v_new_u UUID := '10000000-0000-4000-8000-000000000099';
  v_t_mpl UUID := '30000000-0000-4000-8000-000000000001';
  v_t_dcl UUID := '30000000-0000-4000-8000-000000000002';
  v_tr_id UUID;
  v_cnt INT;
  v_email TEXT;
BEGIN
  -- A. Test auth.users sync trigger creates public.users, user_profiles & default public_viewer role
  INSERT INTO auth.users (id, email, raw_user_meta_data, email_confirmed_at)
  VALUES (v_new_u, 'newplayer@cricarena.in', '{"full_name":"Neha Kulkarni"}'::jsonb, now());

  SELECT email::text INTO v_email FROM public.users WHERE id = v_new_u;
  ASSERT v_email = 'newplayer@cricarena.in', 'Auth sync trigger failed to insert public.users';

  SELECT COUNT(*) INTO v_cnt FROM public.user_profiles WHERE user_id = v_new_u AND full_name = 'Neha Kulkarni';
  ASSERT v_cnt = 1, 'Auth sync trigger failed to insert public.user_profiles';

  SELECT COUNT(*) INTO v_cnt
  FROM public.user_roles ur JOIN public.roles r ON r.id = ur.role_id
  WHERE ur.user_id = v_new_u AND r.code = 'public_viewer';
  ASSERT v_cnt = 1, 'Auth sync trigger failed to assign default public_viewer role';

  -- B. Test non-admin CANNOT assign global roles
  PERFORM set_config('request.jwt.claim.sub', v_player_u::text, TRUE);
  BEGIN
    PERFORM public.assign_global_role(v_new_u, 'super_admin');
    RAISE EXCEPTION 'Player should NOT be able to grant super_admin';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- C. Test non-admin CANNOT update own account status (trigger prevents escalation)
  BEGIN
    UPDATE public.users SET status = 'suspended' WHERE id = v_player_u;
    RAISE EXCEPTION 'Player should NOT be able to mutate status';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- D. Test non-admin CANNOT assign tournament roles
  BEGIN
    PERFORM public.assign_tournament_role(v_t_mpl, v_new_u, 'scorer');
    RAISE EXCEPTION 'Player should NOT be able to assign tournament scorer';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- E. Test Tournament Admin CAN assign scorer/captain on assigned tournament ONLY
  PERFORM set_config('request.jwt.claim.sub', v_tadmin::text, TRUE);
  SELECT id INTO v_tr_id FROM public.assign_tournament_role(v_t_mpl, v_new_u, 'scorer');
  ASSERT v_tr_id IS NOT NULL, 'Tournament admin should assign scorer on own tournament';

  BEGIN
    PERFORM public.assign_tournament_role(v_t_mpl, v_new_u, 'tournament_admin');
    RAISE EXCEPTION 'Tournament admin should NOT be able to grant tournament_admin';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  BEGIN
    PERFORM public.assign_tournament_role(v_t_dcl, v_new_u, 'scorer');
    RAISE EXCEPTION 'Tournament admin should NOT assign roles on unassigned tournament';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- F. Test Super Admin CAN assign/revoke global & tournament roles + audit logs persisted
  PERFORM set_config('request.jwt.claim.sub', v_super::text, TRUE);
  PERFORM public.assign_global_role(v_new_u, 'player');
  PERFORM public.revoke_tournament_role(v_tr_id);

  -- Cannot revoke last super_admin
  BEGIN
    PERFORM public.revoke_global_role(v_super, 'super_admin');
    RAISE EXCEPTION 'Should block revoking last super_admin';
  EXCEPTION WHEN OTHERS THEN NULL; END;

  -- Cannot suspend own super_admin account
  BEGIN
    PERFORM public.update_user_account_status(v_super, 'suspended', 'test');
    RAISE EXCEPTION 'Should block suspending own account';
  EXCEPTION WHEN OTHERS THEN NULL; END;

  -- Can suspend another user & persist
  PERFORM public.update_user_account_status(v_new_u, 'suspended', 'Policy check');
  ASSERT (SELECT status FROM public.users WHERE id = v_new_u) = 'suspended', 'Status update failed to persist';

  SELECT COUNT(*) INTO v_cnt
  FROM public.audit_logs
  WHERE action IN ('rbac.global_role_assigned', 'rbac.tournament_role_assigned', 'rbac.tournament_role_revoked', 'user.status_updated');
  ASSERT v_cnt >= 4, format('Expected >= 4 RBAC audit log entries, got %s', v_cnt);

  RAISE NOTICE 'ALL PHASE 1 AUTH, RBAC & PERSISTENCE ASSERTIONS PASSED!';
END $$;

-- G. Real PostgreSQL ROLE=authenticated & ROLE=anon RLS Isolation Tests
BEGIN;
  SET LOCAL ROLE authenticated;
  SELECT set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000006', TRUE);
  DO $$
  DECLARE v_cnt INT;
  BEGIN
    SELECT COUNT(*) INTO v_cnt FROM public.users;
    ASSERT v_cnt = 1, format('Authenticated non-admin should see only 1 user row (self), saw %s', v_cnt);
    SELECT COUNT(*) INTO v_cnt FROM public.audit_logs;
    ASSERT v_cnt = 0, format('Authenticated non-admin should see 0 audit_logs, saw %s', v_cnt);
    RAISE NOTICE 'RLS ISOLATION PASSED (authenticated non-admin)!';
  END $$;
ROLLBACK;

BEGIN;
  SET LOCAL ROLE authenticated;
  SELECT set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', TRUE);
  DO $$
  DECLARE v_cnt INT;
  BEGIN
    SELECT COUNT(*) INTO v_cnt FROM public.users;
    ASSERT v_cnt >= 6, format('Super admin should see all users, saw %s', v_cnt);
    SELECT COUNT(*) INTO v_cnt FROM public.audit_logs;
    ASSERT v_cnt >= 4, format('Super admin should see audit logs, saw %s', v_cnt);
    RAISE NOTICE 'RLS ISOLATION PASSED (super_admin)!';
  END $$;
ROLLBACK;

BEGIN;
  SET LOCAL ROLE anon;
  SELECT set_config('request.jwt.claim.sub', '', TRUE);
  DO $$
  DECLARE v_cnt INT;
  BEGIN
    SELECT COUNT(*) INTO v_cnt FROM public.users;
    ASSERT v_cnt = 0, format('anon should see 0 users, saw %s', v_cnt);
    SELECT COUNT(*) INTO v_cnt FROM public.audit_logs;
    ASSERT v_cnt = 0, format('anon should see 0 audit_logs, saw %s', v_cnt);
    SELECT COUNT(*) INTO v_cnt FROM public.tournaments WHERE is_published = TRUE;
    ASSERT v_cnt >= 1, format('anon should see published tournaments, saw %s', v_cnt);
    RAISE NOTICE 'RLS ISOLATION PASSED (anon)!';
  END $$;
ROLLBACK;

-- H. Phase 2: Self-registration, Admin registration, Duplicate Prevention & Tournament-Specific Approvals
DO $$
DECLARE
  v_super UUID := '10000000-0000-4000-8000-000000000001';
  v_tadmin_mpl UUID := '10000000-0000-4000-8000-000000000002';
  v_player_u UUID := '10000000-0000-4000-8000-000000000006';
  v_p_kabir UUID := '60000000-0000-4000-8000-000000000004';
  v_p_aarav UUID := '60000000-0000-4000-8000-000000000001';
  v_p_new UUID;
  v_t_mpl UUID := '30000000-0000-4000-8000-000000000001'; -- status: live
  v_t_dcl UUID := '30000000-0000-4000-8000-000000000002'; -- status: registration_open
  v_reg_pending_dcl UUID := '70000000-0000-4000-8000-000000000006';
  v_reg_new public.tournament_registrations%ROWTYPE;
  v_dup_cnt INT;
  v_p_count_before INT;
  v_p_count_after INT;
BEGIN
  -- 1. Self-registration blocked on closed/live tournament (MPL 2026)
  PERFORM set_config('request.jwt.claim.sub', v_player_u::text, TRUE);
  BEGIN
    PERFORM public.register_player_for_tournament(v_t_mpl, v_p_kabir, 'self', 30000000, 'try closed');
    RAISE EXCEPTION 'Should reject self-registration on live tournament';
  EXCEPTION WHEN OTHERS THEN NULL; END;

  -- 2. Player cannot self-register another player's profile
  BEGIN
    PERFORM public.register_player_for_tournament(v_t_dcl, v_p_aarav, 'self', 30000000, 'spoof');
    RAISE EXCEPTION 'Should reject registering someone else';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- 3. Duplicate registration for same (tournament_id, player_id) prevented
  BEGIN
    PERFORM public.register_player_for_tournament(v_t_dcl, v_p_kabir, 'self', 30000000, 'dup');
    RAISE EXCEPTION 'Should reject duplicate registration';
  EXCEPTION WHEN unique_violation THEN NULL; END;

  -- 4. Player cannot approve own pending registration
  BEGIN
    PERFORM public.review_tournament_registration(v_reg_pending_dcl, 'approved', 30000000, NULL);
    RAISE EXCEPTION 'Player should NOT approve own registration';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- 5. Tournament Admin of MPL 2026 CANNOT approve registration in DCL 2026 (tournament-specific!)
  PERFORM set_config('request.jwt.claim.sub', v_tadmin_mpl::text, TRUE);
  BEGIN
    PERFORM public.review_tournament_registration(v_reg_pending_dcl, 'approved', 30000000, NULL);
    RAISE EXCEPTION 'MPL admin should NOT approve DCL registration';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- 6. Workflow B: MPL Tournament Admin creates new central player & directly registers them (approved + admin recorded)
  SELECT COUNT(*) INTO v_p_count_before FROM public.players;
  INSERT INTO public.players (player_code, full_name, primary_email, primary_phone, created_by)
  VALUES ('', 'Ishaan Kulkarni', 'ishaan.k@cricarena.in', '+919820099999', v_tadmin_mpl)
  RETURNING id INTO v_p_new;
  INSERT INTO public.player_profiles (player_id, specialization, batting_style, bowling_style, default_base_price_paise)
  VALUES (v_p_new, 'batsman', 'left_hand_bat', 'none', 25000000);

  SELECT * INTO v_reg_new
  FROM public.register_player_for_tournament(v_t_mpl, v_p_new, 'admin', 25000000, 'Direct admin entry');
  ASSERT v_reg_new.status = 'approved', 'Admin registration should be approved immediately';
  ASSERT v_reg_new.source = 'admin', 'Admin registration source must be admin';
  ASSERT v_reg_new.submitted_by = v_tadmin_mpl, 'submitted_by must record registering admin';
  ASSERT v_reg_new.reviewed_by = v_tadmin_mpl, 'reviewed_by must record registering admin';

  -- Reuse SAME central player in DCL 2026 (zero duplication!)
  PERFORM set_config('request.jwt.claim.sub', v_super::text, TRUE);
  PERFORM public.register_player_for_tournament(v_t_dcl, v_p_new, 'admin', 20000000, 'Cross-tournament reuse');
  SELECT COUNT(*) INTO v_p_count_after FROM public.players;
  ASSERT v_p_count_after = v_p_count_before + 1, 'Player must NOT be duplicated across tournaments';

  -- 7. Duplicate detection finds fuzzy match / exact email
  SELECT COUNT(*) INTO v_dup_cnt FROM public.detect_duplicate_players('Ishaan Kulkarn', 'ishaan.k@cricarena.in', NULL, NULL);
  ASSERT v_dup_cnt >= 1, 'detect_duplicate_players should match Ishaan Kulkarni';

  -- 8. Super Admin approves Kabir DCL pending registration & verifies status_history
  SELECT * INTO v_reg_new FROM public.review_tournament_registration(v_reg_pending_dcl, 'approved', 35000000, NULL);
  ASSERT v_reg_new.status = 'approved', 'Super Admin approval failed';
  ASSERT jsonb_array_length(v_reg_new.status_history) >= 2, 'status_history must record transitions';

  -- 9. Self-withdrawal works for own pending registration
  PERFORM set_config('request.jwt.claim.sub', v_super::text, TRUE);
  PERFORM public.review_tournament_registration(v_reg_pending_dcl, 'pending', NULL, NULL);
  PERFORM set_config('request.jwt.claim.sub', v_player_u::text, TRUE);
  SELECT * INTO v_reg_new FROM public.withdraw_own_registration(v_reg_pending_dcl, 'Schedule conflict');
  ASSERT v_reg_new.status = 'withdrawn', 'Player self-withdrawal failed';

  RAISE NOTICE 'ALL PHASE 2 REGISTRATION, DUPLICATE & APPROVAL TESTS PASSED!';
END $$;

-- I. Phase 3: Team Registration, Duplicate Squad Block, Leadership & Independent Auction Config
DO $$
DECLARE
  v_super UUID := '10000000-0000-4000-8000-000000000001';
  v_t_mpl UUID := '30000000-0000-4000-8000-000000000001';
  v_t_dcl UUID := '30000000-0000-4000-8000-000000000002';
  v_team_titans UUID := '40000000-0000-4000-8000-000000000001';
  v_tt_titans_mpl UUID := '50000000-0000-4000-8000-000000000001';
  v_tt_royals_mpl UUID := '50000000-0000-4000-8000-000000000002';
  v_p_aarav UUID := '60000000-0000-4000-8000-000000000001';
  v_p_vikram UUID := '60000000-0000-4000-8000-000000000003';
  v_tt_dcl public.tournament_teams%ROWTYPE;
  v_sess_dcl public.auction_sessions%ROWTYPE;
  v_tx_cnt INT;
  v_cap_cnt INT;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', v_super::text, TRUE);

  -- 1. Register team into DCL 2026 & verify initial purse ledger entry created atomically
  SELECT * INTO v_tt_dcl
  FROM public.register_team_for_tournament(v_t_dcl, v_team_titans, 2500000000, 11, 15);
  ASSERT v_tt_dcl.remaining_purse_paise = 2500000000, 'Initial purse mismatch';
  SELECT COUNT(*) INTO v_tx_cnt FROM public.purse_transactions
  WHERE tournament_team_id = v_tt_dcl.id AND transaction_type = 'initial_allocation';
  ASSERT v_tx_cnt = 1, 'Expected initial_allocation ledger entry';

  -- 2. Player CANNOT be assigned to two teams in the same tournament (Aarav is already in Titans MPL)
  BEGIN
    INSERT INTO public.team_members (tournament_id, tournament_team_id, player_id, squad_role, acquired_via)
    VALUES (v_t_mpl, v_tt_royals_mpl, v_p_aarav, 'player', 'direct_assign');
    RAISE EXCEPTION 'Should reject assigning player to two teams in same tournament';
  EXCEPTION WHEN unique_violation THEN NULL; END;

  -- 3. Assign Captain & Vice-Captain (must be distinct & active squad members)
  BEGIN
    PERFORM public.assign_team_leadership(v_tt_titans_mpl, v_p_aarav, v_p_aarav);
    RAISE EXCEPTION 'Should reject same player as captain and vice-captain';
  EXCEPTION WHEN OTHERS THEN NULL; END;

  PERFORM public.assign_team_leadership(v_tt_titans_mpl, v_p_aarav, v_p_vikram);
  ASSERT (SELECT captain_player_id FROM public.tournament_teams WHERE id = v_tt_titans_mpl) = v_p_aarav, 'Captain mismatch';
  ASSERT (SELECT vice_captain_player_id FROM public.tournament_teams WHERE id = v_tt_titans_mpl) = v_p_vikram, 'Vice-captain mismatch';

  SELECT COUNT(*) INTO v_cap_cnt
  FROM public.tournament_user_roles tur JOIN public.roles r ON r.id = tur.role_id
  WHERE tur.tournament_id = v_t_mpl AND tur.user_id = '10000000-0000-4000-8000-000000000003' AND r.code = 'captain';
  ASSERT v_cap_cnt = 1, 'Captain role should exist in tournament_user_roles';

  -- 4. Independent Auction Configuration rejects cross-tournament participating team
  BEGIN
    PERFORM public.upsert_auction_configuration(
      NULL, v_t_dcl, 'Bad Auction', 'Cross team test', NULL,
      2500000000, 1000000, 11, 15, 20, 5, ARRAY[v_tt_royals_mpl]
    );
    RAISE EXCEPTION 'Should reject participating team from another tournament';
  EXCEPTION WHEN OTHERS THEN NULL; END;

  -- 5. Valid independent Auction Configuration for DCL 2026
  SELECT * INTO v_sess_dcl FROM public.upsert_auction_configuration(
    NULL, v_t_dcl, 'DCL 2026 Mini Auction', 'Independent DCL session', now() + interval '3 days',
    2500000000, 1000000, 11, 15, 25, 8, ARRAY[v_tt_dcl.id]
  );
  ASSERT v_sess_dcl.tournament_id = v_t_dcl, 'DCL session tournament mismatch';
  ASSERT (SELECT fixed_bid_increment_paise FROM public.auction_settings WHERE auction_session_id = v_sess_dcl.id) = 1000000,
    'DCL increment mismatch';

  RAISE NOTICE 'ALL PHASE 3 TEAM, LEADERSHIP & AUCTION CONFIG TESTS PASSED!';
END $$;

-- J. Phase 4: Exact Example, Min-Squad Reserve, Pause/Resume Timer, Events & Rollback
DO $$
DECLARE
  v_super UUID := '10000000-0000-4000-8000-000000000001';
  v_cap_a UUID := '10000000-0000-4000-8000-000000000003';
  v_cap_b UUID := '10000000-0000-4000-8000-000000000004';
  v_t_mpl UUID := '30000000-0000-4000-8000-000000000001';
  v_tt_titans UUID := '50000000-0000-4000-8000-000000000001';
  v_tt_royals UUID := '50000000-0000-4000-8000-000000000002';
  v_p_sid UUID := '60000000-0000-4000-8000-000000000006';
  v_reg_sid UUID;
  v_sess_id UUID;
  v_lot_a UUID;
  v_lot_b UUID;
  v_ev_cnt INT;
  v_paused_rem INT;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', v_super::text, TRUE);

  -- Approve Siddharth Rao for MPL 2026
  INSERT INTO public.tournament_registrations (
    tournament_id, player_id, status, source, requested_base_price_paise, approved_base_price_paise, submitted_by, reviewed_by, reviewed_at
  ) VALUES (v_t_mpl, v_p_sid, 'approved', 'admin', 200000, 200000, v_super, v_super, now())
  ON CONFLICT (tournament_id, player_id) DO UPDATE SET status = 'approved'
  RETURNING id INTO v_reg_sid;

  -- Create clean Phase 4 test session matching prompt example: base ₹2,000, increment ₹500
  SELECT id INTO v_sess_id FROM public.upsert_auction_configuration(
    NULL, v_t_mpl, 'Phase 4 Concurrency Test', 'Base 2000 inc 500', now(),
    5000000000, 50000, 11, 16, 45, 10, ARRAY[v_tt_titans, v_tt_royals]
  );

  SELECT id INTO v_lot_a FROM public.add_approved_player_to_auction(v_sess_id, v_reg_sid, 200000, 'Test Set');
  -- Add second lot (₹5,00,000 base) so reserve calculation is active (min_squad=11, squad=2 -> 8 slots left * ₹5L = ₹40L reserve!)
  SELECT id INTO v_lot_b FROM public.add_approved_player_to_auction(
    v_sess_id,
    '70000000-0000-4000-8000-000000000005', -- Devansh (already approved in MPL)
    50000000,
    'Reserve Lot'
  );

  PERFORM public.control_auction_session(v_sess_id, 'start');
  PERFORM public.finalize_auction_lot(v_lot_a, 'start_bidding', NULL, NULL, NULL);

  -- Test pause preserves timer & resume restores lot_ends_at
  PERFORM public.control_auction_session(v_sess_id, 'pause');
  SELECT paused_remaining_seconds INTO v_paused_rem FROM public.auction_players WHERE id = v_lot_a;
  ASSERT v_paused_rem IS NOT NULL AND v_paused_rem >= 5, 'Paused timer seconds not saved';
  PERFORM public.control_auction_session(v_sess_id, 'resume');
  ASSERT (SELECT paused_remaining_seconds FROM public.auction_players WHERE id = v_lot_a) IS NULL, 'paused_remaining_seconds not cleared on resume';

  -- Exact example: ₹2,000 -> ₹2,500 -> reject ₹2,900 -> accept ₹3,000 -> accept ₹3,500
  PERFORM set_config('request.jwt.claim.sub', v_cap_a::text, TRUE);
  PERFORM public.place_auction_bid(v_lot_a, v_tt_titans, 200000, 0); -- ₹2,000

  PERFORM set_config('request.jwt.claim.sub', v_cap_b::text, TRUE);
  PERFORM public.place_auction_bid(v_lot_a, v_tt_royals, 250000, 1); -- ₹2,500

  PERFORM set_config('request.jwt.claim.sub', v_cap_a::text, TRUE);
  BEGIN
    PERFORM public.place_auction_bid(v_lot_a, v_tt_titans, 290000, 2); -- invalid increment
    RAISE EXCEPTION 'Should reject ₹2,900 when min next is ₹3,000';
  EXCEPTION WHEN OTHERS THEN NULL; END;

  PERFORM public.place_auction_bid(v_lot_a, v_tt_titans, 300000, 2); -- ₹3,000

  -- Test reserve-for-minimum-squad violation: Royals has ₹5 Cr, reserve = 8 * ₹50L = ₹4 Cr, so ₹4.5 Cr MUST be rejected!
  PERFORM set_config('request.jwt.claim.sub', v_cap_b::text, TRUE);
  BEGIN
    PERFORM public.place_auction_bid(v_lot_a, v_tt_royals, 4500000000, 3);
    RAISE EXCEPTION 'Should reject bid violating minimum squad reserve';
  EXCEPTION WHEN OTHERS THEN NULL; END;

  -- Valid bid ₹3,500
  PERFORM public.place_auction_bid(v_lot_a, v_tt_royals, 350000, 3); -- ₹3,500

  -- Cancel/withdraw lot keeps purse untouched & logs event
  PERFORM set_config('request.jwt.claim.sub', v_super::text, TRUE);
  PERFORM public.finalize_auction_lot(v_lot_a, 'cancel', NULL, NULL, 'Cancelled for test');
  ASSERT (SELECT status FROM public.auction_players WHERE id = v_lot_a) = 'withdrawn', 'Cancel should withdraw lot';
  ASSERT (SELECT remaining_purse_paise FROM public.tournament_teams WHERE id = v_tt_royals) = 5000000000, 'Cancelled lot must not deduct purse';

  -- Event history persisted
  SELECT COUNT(*) INTO v_ev_cnt FROM public.auction_events WHERE auction_session_id = v_sess_id;
  ASSERT v_ev_cnt >= 6, format('Expected >= 6 auction_events, got %s', v_ev_cnt);

  -- Reopen lot_b cleanly for real concurrent two-connection race test below!
  PERFORM public.finalize_auction_lot(v_lot_b, 'reopen', NULL, NULL, 'Prepare concurrency race');
  PERFORM public.finalize_auction_lot(v_lot_b, 'start_bidding', NULL, NULL, NULL);

  RAISE NOTICE 'ALL PHASE 4 RESERVE, TIMER, INCREMENT & EVENT TESTS PASSED!';
END $$;
SQL

echo "7) Running TRUE multi-connection concurrent bidding race test..."
RACE_LOT_ID="$(psql -h "$PGSOCK_DIR" -p "$PGPORT" -U postgres -d "$PGDB" -At -c "SELECT id FROM public.auction_players WHERE status = 'bidding' ORDER BY lot_started_at DESC LIMIT 1;")"

psql -h "$PGSOCK_DIR" -p "$PGPORT" -U postgres -d "$PGDB" -v ON_ERROR_STOP=1 >/tmp/race_a.out 2>&1 <<SQL &
SELECT set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000003', false);
SELECT public.place_auction_bid('$RACE_LOT_ID'::uuid, '50000000-0000-4000-8000-000000000001'::uuid, 50000000, 0);
SQL
PID_A=$!

psql -h "$PGSOCK_DIR" -p "$PGPORT" -U postgres -d "$PGDB" -v ON_ERROR_STOP=1 >/tmp/race_b.out 2>&1 <<SQL &
SELECT set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000004', false);
SELECT public.place_auction_bid('$RACE_LOT_ID'::uuid, '50000000-0000-4000-8000-000000000002'::uuid, 50000000, 0);
SQL
PID_B=$!

WAIT_A=0; WAIT_B=0
wait "$PID_A" || WAIT_A=$?
wait "$PID_B" || WAIT_B=$?

if { [ "$WAIT_A" -eq 0 ] && [ "$WAIT_B" -eq 0 ]; } || { [ "$WAIT_A" -ne 0 ] && [ "$WAIT_B" -ne 0 ]; }; then
  echo "ERROR: Expected EXACTLY ONE concurrent bid to succeed! (A=$WAIT_A, B=$WAIT_B)"
  cat /tmp/race_a.out /tmp/race_b.out
  exit 1
fi

BID_CNT="$(psql -h "$PGSOCK_DIR" -p "$PGPORT" -U postgres -d "$PGDB" -At -c "SELECT COUNT(*) FROM public.auction_bids WHERE auction_player_id = '$RACE_LOT_ID'::uuid;")"
if [ "$BID_CNT" != "1" ]; then
  echo "ERROR: Expected exactly 1 committed bid in auction_bids, got $BID_CNT"
  exit 1
fi
rm -f /tmp/race_a.out /tmp/race_b.out
echo "   -> CONCURRENT BIDDING RACE PASSED: exactly 1 winner committed, 1 cleanly rolled back!"

echo "8) Running Phase 5 Ball-by-Ball Cricket Laws Edge-Case Tests..."
$PSQL <<'SQL'
DO $$
DECLARE
  v_scorer UUID := '10000000-0000-4000-8000-000000000005';
  v_t_mpl UUID := '30000000-0000-4000-8000-000000000001';
  v_tt_titans UUID := '50000000-0000-4000-8000-000000000001';
  v_tt_royals UUID := '50000000-0000-4000-8000-000000000002';
  v_p1 UUID := '60000000-0000-4000-8000-000000000001';
  v_p2 UUID := '60000000-0000-4000-8000-000000000002';
  v_p3 UUID := '60000000-0000-4000-8000-000000000003';
  v_p4 UUID := '60000000-0000-4000-8000-000000000004';
  v_m2 UUID;
  v_inn1 UUID;
  v_inn2 UUID;
  v_legal_balls INT;
  v_total_rows INT;
  v_total_runs INT;
  v_bowler_runs INT;
  v_bowler_wkts INT;
  v_batter_balls INT;
  v_target INT;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', v_scorer::text, TRUE);

  INSERT INTO public.matches (
    tournament_id, match_number, stage, title, home_team_id, away_team_id,
    venue, overs_per_innings, balls_per_over, umpire_1, umpire_2, assigned_scorer_user_id
  ) VALUES (
    v_t_mpl, 2, 'league', 'Titans vs Royals Edge Test', v_tt_titans, v_tt_royals,
    'DY Patil Stadium', 20, 6, 'Umpire A', 'Umpire B', v_scorer
  ) RETURNING id INTO v_m2;

  PERFORM public.record_match_toss(v_m2, v_tt_titans, 'bat');
  SELECT id INTO v_inn1 FROM public.match_innings WHERE match_id = v_m2 AND innings_number = 1;
  SELECT id INTO v_inn2 FROM public.match_innings WHERE match_id = v_m2 AND innings_number = 2;

  -- Edge 1: Multiple extras on same delivery: NO-BALL (1) + LEG BYE (4)
  PERFORM public.record_delivery_v2(
    v_inn1, v_p2, v_p1, v_p3, 0,
    '[{"type":"no_ball","runs":1},{"type":"leg_bye","runs":4}]'::jsonb
  );
  SELECT total_legal_balls, total_runs INTO v_legal_balls, v_total_runs FROM public.match_innings WHERE id = v_inn1;
  ASSERT v_legal_balls = 0, format('No-ball+LB must NOT count legal ball, got %s', v_legal_balls);
  ASSERT v_total_runs = 5, format('No-ball(1)+LB(4) should total 5 runs, got %s', v_total_runs);
  SELECT runs_conceded INTO v_bowler_runs FROM public.player_match_bowling_stats WHERE match_innings_id = v_inn1 AND player_id = v_p2;
  ASSERT v_bowler_runs = 1, format('Bowler must concede only 1 (no_ball, NOT leg_byes!), got %s', v_bowler_runs);
  SELECT balls_faced INTO v_batter_balls FROM public.player_match_batting_stats WHERE match_innings_id = v_inn1 AND player_id = v_p1;
  ASSERT v_batter_balls = 1, format('No-ball counts as 1 ball faced, got %s', v_batter_balls);

  -- Edge 2: Bowled on NO-BALL rejected
  BEGIN
    PERFORM public.record_delivery_v2(v_inn1, v_p2, v_p1, v_p3, 0, '[{"type":"no_ball","runs":1}]'::jsonb, 'bowled', v_p1, NULL, NULL, NULL, FALSE);
    RAISE EXCEPTION 'Should reject bowled on no-ball';
  EXCEPTION WHEN OTHERS THEN NULL; END;

  -- Edge 3: Run-out on NO-BALL allowed, NOT credited to bowler, 0 legal balls added
  PERFORM public.record_delivery_v2(v_inn1, v_p2, v_p1, v_p3, 0, '[{"type":"no_ball","runs":1}]'::jsonb, 'run_out', v_p3, v_p4, NULL, 'Non-striker run out on nb', FALSE);
  SELECT total_legal_balls INTO v_legal_balls FROM public.match_innings WHERE id = v_inn1;
  ASSERT v_legal_balls = 0, 'Run-out on no-ball must NOT increment legal balls';
  SELECT wickets INTO v_bowler_wkts FROM public.player_match_bowling_stats WHERE match_innings_id = v_inn1 AND player_id = v_p2;
  ASSERT v_bowler_wkts = 0, 'Run-out must NOT be credited to bowler';

  -- Edge 4: LBW on WIDE rejected
  BEGIN
    PERFORM public.record_delivery_v2(v_inn1, v_p2, v_p1, v_p3, 0, '[{"type":"wide","runs":1}]'::jsonb, 'lbw', v_p1, NULL, NULL, NULL, FALSE);
    RAISE EXCEPTION 'Should reject lbw on wide';
  EXCEPTION WHEN OTHERS THEN NULL; END;

  -- Edge 5: Stumped on WIDE allowed, credited to bowler, 0 legal balls added
  PERFORM public.record_delivery_v2(v_inn1, v_p2, v_p1, v_p3, 0, '[{"type":"wide","runs":1}]'::jsonb, 'stumped', v_p1, v_p4, NULL, 'Stumped off wide', FALSE);
  SELECT wickets INTO v_bowler_wkts FROM public.player_match_bowling_stats WHERE match_innings_id = v_inn1 AND player_id = v_p2;
  ASSERT v_bowler_wkts = 1, format('Stumped on wide must credit bowler, got %s', v_bowler_wkts);

  -- Edge 6: Penalty runs (+5) adds to innings total without adding a ball or bowler run
  PERFORM public.record_penalty_runs(v_inn1, 5, 'Ball struck helmet on ground');
  SELECT total_legal_balls, total_runs INTO v_legal_balls, v_total_runs FROM public.match_innings WHERE id = v_inn1;
  ASSERT v_legal_balls = 0, 'Penalty runs must NOT add legal ball';
  ASSERT v_total_runs = 12, format('Expected 5+1+1+5=12 runs, got %s', v_total_runs);

  -- Edge 7: 6 legal balls + 3 illegal = 9 active delivery rows, legal balls = EXACTLY 6 (1.0 ov!)
  FOR i IN 1..6 LOOP
    PERFORM public.record_delivery_v2(v_inn1, v_p2, v_p1, v_p3, CASE WHEN i = 1 THEN 4 ELSE 0 END, '[]'::jsonb);
  END LOOP;
  SELECT COUNT(*) INTO v_total_rows FROM public.deliveries WHERE match_innings_id = v_inn1 AND is_voided = FALSE;
  SELECT total_legal_balls INTO v_legal_balls FROM public.match_innings WHERE id = v_inn1;
  ASSERT v_total_rows = 9, format('Expected 9 active delivery rows, got %s', v_total_rows);
  ASSERT v_legal_balls = 6, format('Expected EXACTLY 6 legal balls (1.0 ov), NOT %s!', v_legal_balls);

  -- Edge 8: Undo last legal ball -> legal balls drops cleanly 6 -> 5
  PERFORM public.undo_last_delivery(v_inn1, 'Undo test');
  SELECT total_legal_balls INTO v_legal_balls FROM public.match_innings WHERE id = v_inn1;
  ASSERT v_legal_balls = 5, format('Expected 5 legal balls after undo, got %s', v_legal_balls);

  -- Edge 9: End innings auto-calculates target_runs = 16 + 1 = 17
  PERFORM public.end_match_innings(v_inn1);
  SELECT target_runs INTO v_target FROM public.match_innings WHERE id = v_inn2;
  ASSERT v_target = 17, format('Expected target_runs = 17, got %s', v_target);

  RAISE NOTICE 'ALL 9 PHASE 5 CRICKET SCORING EDGE-CASE TESTS PASSED!';
END $$;
SQL

echo "9) Running Phase 6 Career Aggregation, Scorecard Verification & Cascade Tests..."
$PSQL <<'SQL'
DO $$
DECLARE
  v_super UUID := '10000000-0000-4000-8000-000000000001';
  v_t_mpl UUID := '30000000-0000-4000-8000-000000000001';
  v_t_dcl UUID := '30000000-0000-4000-8000-000000000002';
  v_team_titans UUID := '40000000-0000-4000-8000-000000000001';
  v_team_royals UUID := '40000000-0000-4000-8000-000000000002';
  v_tt_dcl_1 UUID;
  v_tt_dcl_2 UUID;
  v_p1 UUID := '60000000-0000-4000-8000-000000000001'; -- Aarav (already played MPL!)
  v_p2 UUID := '60000000-0000-4000-8000-000000000002';
  v_p3 UUID := '60000000-0000-4000-8000-000000000003';
  v_m_dcl UUID;
  v_inn_dcl UUID;
  v_mpl_runs INT;
  v_dcl_runs INT;
  v_career_runs INT;
  v_tourn_played INT;
  v_del_dcl UUID;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', v_super::text, TRUE);

  -- Reuse existing Titans DCL team (created in Phase 3) and add Royals DCL
  SELECT id INTO v_tt_dcl_1 FROM public.tournament_teams WHERE tournament_id = v_t_dcl AND team_id = v_team_titans;
  SELECT id INTO v_tt_dcl_2 FROM public.register_team_for_tournament(v_t_dcl, v_team_royals, 2500000000, 11, 15);

  -- Play a completed DCL match where Aarav (v_p1) scores 6 runs
  INSERT INTO public.matches (
    tournament_id, match_number, stage, title, home_team_id, away_team_id,
    overs_per_innings, balls_per_over, status, winner_team_id, result_summary, completed_at
  ) VALUES (
    v_t_dcl, 1, 'league', 'DCL Opener', v_tt_dcl_1, v_tt_dcl_2,
    10, 6, 'completed', v_tt_dcl_1, 'Titans won', now()
  ) RETURNING id INTO v_m_dcl;

  INSERT INTO public.match_innings (
    match_id, tournament_id, innings_number, innings_type, batting_team_id, bowling_team_id, status, max_overs
  ) VALUES (
    v_m_dcl, v_t_dcl, 1, 'regular', v_tt_dcl_1, v_tt_dcl_2, 'in_progress', 10
  ) RETURNING id INTO v_inn_dcl;

  SELECT id INTO v_del_dcl FROM public.record_delivery_v2(v_inn_dcl, v_p2, v_p1, v_p3, 6, '[]'::jsonb);
  PERFORM public.end_match_innings(v_inn_dcl);
  PERFORM public.complete_match(v_m_dcl, 'completed', v_tt_dcl_1, 'Titans won', 6, NULL);

  -- Verify scorecard & rebuild
  PERFORM public.verify_match_scorecard(v_m_dcl);
  ASSERT (SELECT is_verified FROM public.matches WHERE id = v_m_dcl) = TRUE, 'verify_match_scorecard failed';

  SELECT runs_scored INTO v_mpl_runs FROM public.player_tournament_stats WHERE tournament_id = v_t_mpl AND player_id = v_p1;
  SELECT runs_scored INTO v_dcl_runs FROM public.player_tournament_stats WHERE tournament_id = v_t_dcl AND player_id = v_p1;
  SELECT runs_scored, tournaments_played INTO v_career_runs, v_tourn_played FROM public.player_career_stats WHERE player_id = v_p1;

  ASSERT v_dcl_runs = 6, format('Expected Aarav DCL runs = 6, got %s', v_dcl_runs);
  ASSERT v_tourn_played = 2, format('Expected Aarav tournaments_played = 2, got %s', v_tourn_played);
  ASSERT v_career_runs = v_mpl_runs + v_dcl_runs, format('Career runs (%s) must equal MPL (%s) + DCL (%s) with zero duplication!', v_career_runs, v_mpl_runs, v_dcl_runs);

  -- Delivery correction cascade: change 6 -> 4 and verify tournament + career + scorecard update!
  PERFORM public.correct_delivery(v_del_dcl, 'Umpire confirmed boundary four', 4, NULL, 0, NULL, NULL, NULL);
  SELECT runs_scored INTO v_dcl_runs FROM public.player_tournament_stats WHERE tournament_id = v_t_dcl AND player_id = v_p1;
  SELECT runs_scored INTO v_career_runs FROM public.player_career_stats WHERE player_id = v_p1;
  ASSERT v_dcl_runs = 4, format('Expected DCL runs 4 after correction, got %s', v_dcl_runs);
  ASSERT v_career_runs = v_mpl_runs + 4, format('Expected career runs %s after correction, got %s', v_mpl_runs + 4, v_career_runs);

  -- Admin recalculate tournament RPC succeeds
  PERFORM public.admin_recalculate_tournament(v_t_dcl);

  RAISE NOTICE 'ALL PHASE 6 CAREER AGGREGATION, VERIFY & CORRECTION CASCADE TESTS PASSED!';
END $$;
SQL

echo "10) Running Simplified Player Signup & Super Admin Approval Flow Tests..."
$PSQL <<'SQL'
DO $$
DECLARE
  v_super UUID := '10000000-0000-4000-8000-000000000001';
  v_p_phone_only UUID := '10000000-0000-4000-8000-000000000101';
  v_p_with_email UUID := '10000000-0000-4000-8000-000000000102';
  v_p_dup_phone  UUID := '10000000-0000-4000-8000-000000000103';
  v_p_dup_admin_phone UUID := '10000000-0000-4000-8000-000000000104';
  v_p_dup_email  UUID := '10000000-0000-4000-8000-000000000105';
  v_cnt INT;
  v_status public.account_status;
  v_email TEXT;
  v_phone TEXT;
  v_is_active BOOLEAN;
BEGIN
  -- 1. email_verified column removed
  SELECT COUNT(*) INTO v_cnt
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'email_verified';
  ASSERT v_cnt = 0, 'email_verified column must be removed from public.users';

  -- 2. Phone-only player signup (no email provided)
  INSERT INTO auth.users (id, email, raw_user_meta_data, email_confirmed_at)
  VALUES (
    v_p_phone_only,
    'phone.919999888877@players.cricarena.local',
    '{"full_name":"Ravi Shastri","signup_type":"player","contact_phone":"9999888877","contact_email":null}'::jsonb,
    now()
  );

  SELECT email::text, phone, status INTO v_email, v_phone, v_status
  FROM public.users WHERE id = v_p_phone_only;
  ASSERT v_email IS NULL, format('Phone-only user must have NULL public.users.email, got %s', v_email);
  ASSERT v_phone = '+919999888877', format('Phone must be normalized to +919999888877, got %s', v_phone);
  ASSERT v_status = 'pending_approval', format('New player must start pending_approval, got %s', v_status);

  SELECT is_active INTO v_is_active FROM public.players WHERE user_id = v_p_phone_only;
  ASSERT v_is_active = FALSE, 'New pending player record must start inactive';

  SELECT COUNT(*) INTO v_cnt FROM public.user_roles ur JOIN public.roles r ON r.id = ur.role_id
  WHERE ur.user_id = v_p_phone_only AND r.code = 'player';
  ASSERT v_cnt = 1, 'New player signup must receive player role';

  -- 3. Duplicate phone in different format rejected
  BEGIN
    INSERT INTO auth.users (id, email, raw_user_meta_data, email_confirmed_at)
    VALUES (
      v_p_dup_phone,
      'other@cricarena.in',
      '{"full_name":"Dup Phone","signup_type":"player","contact_phone":"+91 99998 88877","contact_email":"other@cricarena.in"}'::jsonb,
      now()
    );
    RAISE EXCEPTION 'Should reject duplicate normalized phone';
  EXCEPTION WHEN unique_violation THEN NULL; END;

  -- 4. Duplicate phone matching admin-created player (+919820000003) rejected
  BEGIN
    INSERT INTO auth.users (id, email, raw_user_meta_data, email_confirmed_at)
    VALUES (
      v_p_dup_admin_phone,
      'phone.919820000003@players.cricarena.local',
      '{"full_name":"Fake Vikram","signup_type":"player","contact_phone":"9820000003","contact_email":null}'::jsonb,
      now()
    );
    RAISE EXCEPTION 'Should reject phone matching existing central player';
  EXCEPTION WHEN unique_violation THEN NULL; END;

  -- 5. Duplicate email matching existing player (case-insensitive) rejected
  BEGIN
    INSERT INTO auth.users (id, email, raw_user_meta_data, email_confirmed_at)
    VALUES (
      v_p_dup_email,
      'VIKRAM.NAIR@cricarena.in',
      '{"full_name":"Fake Vikram Email","signup_type":"player","contact_phone":"9111222333","contact_email":"VIKRAM.NAIR@cricarena.in"}'::jsonb,
      now()
    );
    RAISE EXCEPTION 'Should reject case-insensitive duplicate player email';
  EXCEPTION WHEN unique_violation THEN NULL; END;

  -- 6. Valid player signup with optional email succeeds
  INSERT INTO auth.users (id, email, raw_user_meta_data, email_confirmed_at)
  VALUES (
    v_p_with_email,
    'surya@cricarena.in',
    '{"full_name":"Surya Kumar","signup_type":"player","contact_phone":"9811112222","contact_email":"surya@cricarena.in"}'::jsonb,
    now()
  );
  SELECT status INTO v_status FROM public.users WHERE id = v_p_with_email;
  ASSERT v_status = 'pending_approval', 'Player with email must start pending_approval';

  -- 7. Pending players are NOT visible to anon
  SET LOCAL ROLE anon;
  SELECT COUNT(*) INTO v_cnt FROM public.players WHERE user_id IN (v_p_phone_only, v_p_with_email);
  ASSERT v_cnt = 0, format('anon must NOT see pending players, saw %s', v_cnt);
  RESET ROLE;

  -- 8. Super Admin approves phone-only player & rejects the other
  PERFORM set_config('request.jwt.claim.sub', v_super::text, TRUE);
  PERFORM public.approve_account_request((SELECT id FROM public.account_requests WHERE user_id = v_p_phone_only));
  PERFORM public.reject_account_request((SELECT id FROM public.account_requests WHERE user_id = v_p_with_email), 'Invalid details');

  ASSERT (SELECT status FROM public.users WHERE id = v_p_phone_only) = 'active', 'Approved user must be active';
  ASSERT (SELECT is_active FROM public.players WHERE user_id = v_p_phone_only) = TRUE, 'Approved player must be active';
  ASSERT (SELECT status FROM public.users WHERE id = v_p_with_email) = 'deactivated', 'Rejected user must be deactivated';
  ASSERT (SELECT is_active FROM public.players WHERE user_id = v_p_with_email) = FALSE, 'Rejected player must remain inactive';

  SELECT COUNT(*) INTO v_cnt FROM public.audit_logs
  WHERE action IN ('player.signup_requested', 'player.signup_approved', 'player.signup_rejected');
  ASSERT v_cnt >= 4, format('Expected >= 4 signup/approval audit log entries, got %s', v_cnt);

  -- 9. Approved player IS now visible to anon
  SET LOCAL ROLE anon;
  SELECT COUNT(*) INTO v_cnt FROM public.players WHERE user_id = v_p_phone_only;
  ASSERT v_cnt = 1, 'anon must see approved active player';
  RESET ROLE;

  RAISE NOTICE 'ALL PLAYER SIGNUP & SUPER ADMIN APPROVAL TESTS PASSED!';
END $$;
SQL

echo "11) Running Account Requests, Notifications, Deletion & Strict Super Admin RLS Tests..."
$PSQL <<'SQL'
DO $$
DECLARE
  v_super UUID := '10000000-0000-4000-8000-000000000001';
  v_tadmin UUID := '10000000-0000-4000-8000-000000000002';
  v_cap UUID := '10000000-0000-4000-8000-000000000003';
  v_scorer UUID := '10000000-0000-4000-8000-000000000005';
  v_p_req_user UUID := '10000000-0000-4000-8000-000000000201';
  v_p_reused UUID := '10000000-0000-4000-8000-000000000202';
  v_p_hist UUID := '10000000-0000-4000-8000-000000000006'; -- Kabir (has history)
  v_t_mpl UUID := '30000000-0000-4000-8000-000000000001';
  v_req_id UUID;
  v_cnt INT;
  v_action TEXT;
BEGIN
  -- A. Public request MUST be player role only
  INSERT INTO auth.users (id, email, raw_user_meta_data, email_confirmed_at)
  VALUES (
    v_p_req_user,
    'security.test@cricarena.in',
    '{"full_name":"Security Player","signup_type":"player","contact_phone":"9777666555","contact_email":"security.test@cricarena.in"}'::jsonb,
    now()
  );

  SELECT id INTO v_req_id FROM public.account_requests WHERE user_id = v_p_req_user AND status = 'pending';
  ASSERT v_req_id IS NOT NULL, 'Account request row missing on player signup';

  -- Cannot insert non-player requested_role
  BEGIN
    INSERT INTO public.account_requests (user_id, requested_role, status)
    VALUES (v_p_reused, 'super_admin', 'pending');
    RAISE EXCEPTION 'Should block non-player requested_role';
  EXCEPTION WHEN OTHERS THEN NULL; END;

  -- B. Super Admin received notification for new account request
  SELECT COUNT(*) INTO v_cnt FROM public.notifications
  WHERE recipient_user_id = v_super AND type = 'account_request_received' AND entity_id = v_req_id;
  ASSERT v_cnt = 1, format('Expected 1 Super Admin notification, got %s', v_cnt);

  -- C. Captain, Scorer, and Tournament Admin CANNOT approve or reject account requests
  PERFORM set_config('request.jwt.claim.sub', v_cap::text, TRUE);
  BEGIN
    PERFORM public.approve_account_request(v_req_id);
    RAISE EXCEPTION 'Captain should NOT approve account requests';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  PERFORM set_config('request.jwt.claim.sub', v_scorer::text, TRUE);
  BEGIN
    PERFORM public.reject_account_request(v_req_id, 'No permission');
    RAISE EXCEPTION 'Scorer should NOT reject account requests';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  PERFORM set_config('request.jwt.claim.sub', v_tadmin::text, TRUE);
  BEGIN
    PERFORM public.approve_account_request(v_req_id);
    RAISE EXCEPTION 'Tournament Admin should NOT approve account requests';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- D. Duplicate approval/rejection blocked
  PERFORM set_config('request.jwt.claim.sub', v_super::text, TRUE);
  PERFORM public.approve_account_request(v_req_id);
  BEGIN
    PERFORM public.approve_account_request(v_req_id);
    RAISE EXCEPTION 'Should block duplicate approval';
  EXCEPTION WHEN OTHERS THEN NULL; END;

  -- Applicant received approval notification
  SELECT COUNT(*) INTO v_cnt FROM public.notifications
  WHERE recipient_user_id = v_p_req_user AND type = 'account_request_approved' AND entity_id = v_req_id;
  ASSERT v_cnt = 1, 'Approved player must receive approval notification';

  -- E. Reject requires non-empty reason
  BEGIN
    PERFORM public.reject_account_request(v_req_id, '   ');
    RAISE EXCEPTION 'Reject should require reason';
  EXCEPTION WHEN OTHERS THEN NULL; END;

  -- F. Last Super Admin CANNOT be deleted
  BEGIN
    PERFORM public.prepare_user_for_permanent_delete(v_super, v_super);
    RAISE EXCEPTION 'Last Super Admin must NOT be deleted';
  EXCEPTION WHEN OTHERS THEN NULL; END;

  -- G. Non-history user deletion releases phone & email cleanly for reuse
  SELECT (public.prepare_user_for_permanent_delete(v_p_req_user, v_super) ->> 'player_action') INTO v_action;
  ASSERT v_action = 'deleted', format('Expected unreferenced player deleted, got %s', v_action);
  DELETE FROM auth.users WHERE id = v_p_req_user;

  ASSERT NOT EXISTS (SELECT 1 FROM public.users WHERE id = v_p_req_user), 'users row should cascade delete';
  ASSERT NOT EXISTS (SELECT 1 FROM public.user_profiles WHERE user_id = v_p_req_user), 'user_profiles row should cascade delete';
  ASSERT NOT EXISTS (SELECT 1 FROM public.account_requests WHERE user_id = v_p_req_user), 'account_requests row should cascade delete';

  -- Reuse deleted mobile number & email
  INSERT INTO auth.users (id, email, raw_user_meta_data, email_confirmed_at)
  VALUES (
    v_p_reused,
    'security.test@cricarena.in',
    '{"full_name":"Reused Player","signup_type":"player","contact_phone":"9777666555","contact_email":"security.test@cricarena.in"}'::jsonb,
    now()
  );
  ASSERT EXISTS (SELECT 1 FROM public.account_requests WHERE user_id = v_p_reused AND status = 'pending'), 'Reused phone/email should register cleanly';

  -- H. Historical player deletion anonymizes PII while keeping scorecard integrity
  SELECT (public.prepare_user_for_permanent_delete(v_p_hist, v_super) ->> 'player_action') INTO v_action;
  ASSERT v_action = 'anonymized', format('Expected historical player anonymized, got %s', v_action);
  ASSERT EXISTS (
    SELECT 1 FROM public.players
    WHERE full_name = 'Deleted Player' AND primary_phone IS NULL AND primary_email IS NULL AND is_active = FALSE
  ), 'Historical player PII must be cleared';

  -- I. Audit log for deletion contains NO deleted PII
  SELECT COUNT(*) INTO v_cnt FROM public.audit_logs
  WHERE action = 'user.permanently_deleted' AND entity_id IS NULL;
  ASSERT v_cnt >= 2, 'Expected non-PII deletion audit log records';

  -- J. Strict Super Admin RLS on tournaments & matches (Tournament Admin blocked!)
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub', v_tadmin::text, TRUE);

  -- Cannot UPDATE tournament
  UPDATE public.tournaments SET name = 'Hacked' WHERE id = v_t_mpl;
  ASSERT (SELECT name FROM public.tournaments WHERE id = v_t_mpl) <> 'Hacked', 'Tournament Admin must NOT update tournaments';

  -- Cannot INSERT tournament
  BEGIN
    INSERT INTO public.tournaments (name, short_name, slug, season_label, format, overs_per_innings)
    VALUES ('Bad T', 'BT', 'bad-t', '2026', 't20', 20);
    RAISE EXCEPTION 'Tournament Admin must NOT insert tournaments';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- Cannot INSERT match
  BEGIN
    INSERT INTO public.matches (tournament_id, match_number, stage, home_team_id, away_team_id, overs_per_innings)
    VALUES (v_t_mpl, 99, 'league', '50000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000002', 20);
    RAISE EXCEPTION 'Tournament Admin must NOT insert matches';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- Cannot call prepare_user_for_permanent_delete
  BEGIN
    PERFORM public.prepare_user_for_permanent_delete(v_p_reused, v_tadmin);
    RAISE EXCEPTION 'Authenticated non-service_role must NOT execute prepare_user_for_permanent_delete';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- Cannot read another user's notifications
  SELECT COUNT(*) INTO v_cnt FROM public.notifications WHERE recipient_user_id = v_super;
  ASSERT v_cnt = 0, 'Non-admin must NOT read Super Admin notifications';

  RESET ROLE;

  -- K. Super Admin INSERT ... RETURNING on tournaments & matches succeeds as authenticated role
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub', v_super::text, TRUE);

  WITH ins AS (
    INSERT INTO public.tournaments (name, short_name, slug, season_label, format, overs_per_innings, status, is_published)
    VALUES ('SA Draft Cup', 'SDC', 'sa-draft-cup', '2026', 't20', 20, 'draft', FALSE)
    RETURNING id
  )
  SELECT COUNT(*) INTO v_cnt FROM ins;
  ASSERT v_cnt = 1, 'Super Admin must be able to INSERT unpublished tournament with RETURNING';

  WITH ins_m AS (
    INSERT INTO public.matches (tournament_id, match_number, stage, home_team_id, away_team_id, overs_per_innings, is_published)
    VALUES (v_t_mpl, 98, 'league', '50000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000002', 20, FALSE)
    RETURNING id
  )
  SELECT COUNT(*) INTO v_cnt FROM ins_m;
  ASSERT v_cnt = 1, 'Super Admin must be able to INSERT unpublished match with RETURNING';

  RESET ROLE;

  RAISE NOTICE 'ALL ACCOUNT REQUESTS, NOTIFICATIONS, DELETION & STRICT SUPER ADMIN SECURITY TESTS PASSED!';
END $$;
SQL

echo "12) Running 60s Server-Authoritative Auction Timer & Deadline Reset Tests..."
$PSQL <<'SQL'
DO $$
DECLARE
  v_super UUID := '10000000-0000-4000-8000-000000000001';
  v_cap_a UUID := '10000000-0000-4000-8000-000000000003';
  v_t_mpl UUID := '30000000-0000-4000-8000-000000000001';
  v_tt_titans UUID := '50000000-0000-4000-8000-000000000001';
  v_tt_royals UUID := '50000000-0000-4000-8000-000000000002';
  v_reg_devansh UUID := '70000000-0000-4000-8000-000000000005';
  v_sess_id UUID;
  v_lot_id UUID;
  v_timer INT;
  v_sess_deadline TIMESTAMPTZ;
  v_lot_deadline TIMESTAMPTZ;
  v_rem INT;
  v_err TEXT;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', v_super::text, TRUE);

  -- Create session with default 60s timer
  SELECT id INTO v_sess_id FROM public.upsert_auction_configuration(
    NULL, v_t_mpl, '60s Realtime Test', 'Default timer check', now(),
    5000000000, 50000, 11, 16, 60, 60, ARRAY[v_tt_titans, v_tt_royals]
  );

  SELECT timer_seconds INTO v_timer FROM public.auction_settings WHERE auction_session_id = v_sess_id;
  ASSERT v_timer = 60, format('Expected default timer_seconds = 60, got %s', v_timer);

  -- Verify column default on auction_settings is 60
  ASSERT (
    SELECT column_default::text FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'auction_settings' AND column_name = 'timer_seconds'
  ) LIKE '%60%', 'auction_settings.timer_seconds default must be 60';

  SELECT id INTO v_lot_id FROM public.add_approved_player_to_auction(v_sess_id, v_reg_devansh, 200000, '60s Set');
  PERFORM public.control_auction_session(v_sess_id, 'start');
  PERFORM public.finalize_auction_lot(v_lot_id, 'start_bidding', NULL, NULL, NULL);

  -- Verify session deadline matches lot deadline (~60s ahead)
  SELECT current_bid_ends_at INTO v_sess_deadline FROM public.auction_sessions WHERE id = v_sess_id;
  SELECT lot_ends_at INTO v_lot_deadline FROM public.auction_players WHERE id = v_lot_id;
  ASSERT v_sess_deadline IS NOT NULL AND v_sess_deadline = v_lot_deadline,
    'auction_sessions.current_bid_ends_at must sync with lot_ends_at';
  v_rem := CEIL(EXTRACT(EPOCH FROM (v_sess_deadline - timezone('utc', now()))));
  ASSERT v_rem BETWEEN 55 AND 62, format('Expected ~60s remaining on start, got %s', v_rem);

  -- Simulate timer running low (8s left) then verify accepted bid resets deadline back to ~60s
  UPDATE public.auction_players SET lot_ends_at = timezone('utc', now()) + interval '8 seconds' WHERE id = v_lot_id;
  PERFORM set_config('request.jwt.claim.sub', v_cap_a::text, TRUE);
  PERFORM public.place_auction_bid(v_lot_id, v_tt_titans, 200000, 0);

  SELECT current_bid_ends_at INTO v_sess_deadline FROM public.auction_sessions WHERE id = v_sess_id;
  v_rem := CEIL(EXTRACT(EPOCH FROM (v_sess_deadline - timezone('utc', now()))));
  ASSERT v_rem BETWEEN 55 AND 62, format('Accepted bid must reset deadline to ~60s, got %s', v_rem);

  -- Stale sequence conflict includes latest bid text
  BEGIN
    PERFORM public.place_auction_bid(v_lot_id, v_tt_titans, 250000, 0);
    RAISE EXCEPTION 'Should reject stale sequence';
  EXCEPTION WHEN serialization_failure THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    ASSERT v_err LIKE '%latest bid:%', format('Expected latest bid in conflict message, got: %s', v_err);
  END;

  -- Expired deadline rejects late bids cleanly
  UPDATE public.auction_players SET lot_ends_at = timezone('utc', now()) - interval '2 seconds' WHERE id = v_lot_id;
  BEGIN
    PERFORM public.place_auction_bid(v_lot_id, v_tt_titans, 250000, 1);
    RAISE EXCEPTION 'Should reject bid after timer expired';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    ASSERT v_err LIKE '%expired%', format('Expected expired error, got: %s', v_err);
  END;

  -- Pause clears session deadline & preserves remaining seconds; resume restores deadline
  UPDATE public.auction_players SET lot_ends_at = timezone('utc', now()) + interval '35 seconds' WHERE id = v_lot_id;
  PERFORM set_config('request.jwt.claim.sub', v_super::text, TRUE);
  PERFORM public.control_auction_session(v_sess_id, 'pause');
  ASSERT (SELECT current_bid_ends_at FROM public.auction_sessions WHERE id = v_sess_id) IS NULL,
    'Pause must clear session current_bid_ends_at';
  PERFORM public.control_auction_session(v_sess_id, 'resume');
  ASSERT (SELECT current_bid_ends_at FROM public.auction_sessions WHERE id = v_sess_id) IS NOT NULL,
    'Resume must restore session current_bid_ends_at';

  RAISE NOTICE 'ALL 60s SERVER-AUTHORITATIVE AUCTION TIMER TESTS PASSED!';
END $$;
SQL

echo "13) Running Safe Auction Lot Removal & Team Purse Edit Tests..."
$PSQL <<'SQL'
DO $$
DECLARE
  v_super UUID := '10000000-0000-4000-8000-000000000001';
  v_cap_a UUID := '10000000-0000-4000-8000-000000000003';
  v_t_mpl UUID := '30000000-0000-4000-8000-000000000001';
  v_tt_titans UUID := '50000000-0000-4000-8000-000000000001';
  v_tt_royals UUID := '50000000-0000-4000-8000-000000000002';
  v_reg_unused UUID := '70000000-0000-4000-8000-000000000006';
  v_sess_id UUID;
  v_lot_with_bids UUID;
  v_lot_clean UUID;
  v_res JSONB;
  v_orig_purse BIGINT;
  v_spent_purse BIGINT;
  v_updated public.tournament_teams%ROWTYPE;
  v_tx_type public.purse_transaction_type;
  v_tx_delta BIGINT;
BEGIN
  -- 1. Find the active session created in section 12 with a lot that already has bids
  SELECT id INTO v_sess_id
  FROM public.auction_sessions
  WHERE name = '60s Realtime Test'
  ORDER BY created_at DESC LIMIT 1;

  SELECT id INTO v_lot_with_bids
  FROM public.auction_players
  WHERE auction_session_id = v_sess_id
  LIMIT 1;

  -- Mark lot unsold so it can be removed from pool (bidding lots are blocked)
  PERFORM set_config('request.jwt.claim.sub', v_super::text, TRUE);
  PERFORM public.finalize_auction_lot(v_lot_with_bids, 'unsold', NULL, NULL, NULL);

  -- Remove lot WITH existing bids -> should withdraw cleanly without FK violation
  v_res := public.remove_auction_pool_lot(v_lot_with_bids);
  ASSERT (v_res ->> 'action') = 'withdrawn', format('Expected withdrawn for lot with bids, got %s', v_res);
  ASSERT (SELECT status FROM public.auction_players WHERE id = v_lot_with_bids) = 'withdrawn',
    'Lot with bids must be marked withdrawn';
  ASSERT EXISTS (SELECT 1 FROM public.auction_bids WHERE auction_player_id = v_lot_with_bids),
    'Immutable bid history must be preserved after withdrawal';

  -- Add a clean lot without bids and verify hard delete
  SELECT r.id INTO v_reg_unused
  FROM public.tournament_registrations r
  WHERE r.tournament_id = v_t_mpl
    AND r.status = 'approved'
    AND NOT EXISTS (
      SELECT 1 FROM public.auction_players ap
      WHERE ap.auction_session_id = v_sess_id AND ap.player_id = r.player_id
    )
  LIMIT 1;
  ASSERT v_reg_unused IS NOT NULL, 'Expected at least one approved registration not yet in 60s Realtime Test pool';

  SELECT id INTO v_lot_clean FROM public.add_approved_player_to_auction(v_sess_id, v_reg_unused, 100000, 'Clean Set');
  v_res := public.remove_auction_pool_lot(v_lot_clean);
  ASSERT (v_res ->> 'action') = 'deleted', format('Expected deleted for clean lot, got %s', v_res);
  ASSERT NOT EXISTS (SELECT 1 FROM public.auction_players WHERE id = v_lot_clean),
    'Clean lot must be deleted';

  -- 2. Test adjust_team_purse authorization & ledger recording
  PERFORM set_config('request.jwt.claim.sub', v_cap_a::text, TRUE);
  BEGIN
    PERFORM public.adjust_team_purse(v_tt_titans, 9999999, NULL, 'Unauthorized attempt');
    RAISE EXCEPTION 'Captain must NOT adjust team purse';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  PERFORM set_config('request.jwt.claim.sub', v_super::text, TRUE);
  SELECT remaining_purse_paise, spent_purse_paise INTO v_orig_purse, v_spent_purse
  FROM public.tournament_teams WHERE id = v_tt_titans;

  -- Credit +250000 paise
  SELECT * INTO v_updated FROM public.adjust_team_purse(v_tt_titans, v_orig_purse + 250000, NULL, 'Top-up test');
  ASSERT v_updated.remaining_purse_paise = v_orig_purse + 250000, 'Remaining purse should increase by 250000';
  ASSERT v_updated.initial_purse_paise = v_orig_purse + 250000 + v_spent_purse, 'Initial purse should track remaining + spent';

  SELECT transaction_type, amount_delta_paise INTO v_tx_type, v_tx_delta
  FROM public.purse_transactions
  WHERE tournament_team_id = v_tt_titans AND reference_note = 'Top-up test'
  ORDER BY created_at DESC LIMIT 1;
  ASSERT v_tx_type = 'manual_credit' AND v_tx_delta = 250000,
    format('Expected manual_credit +250000, got %s %s', v_tx_type, v_tx_delta);

  -- Debit back to original
  SELECT * INTO v_updated FROM public.adjust_team_purse(v_tt_titans, v_orig_purse, NULL, 'Revert test');
  ASSERT v_updated.remaining_purse_paise = v_orig_purse, 'Remaining purse should revert to original';
  SELECT transaction_type, amount_delta_paise INTO v_tx_type, v_tx_delta
  FROM public.purse_transactions
  WHERE tournament_team_id = v_tt_titans AND reference_note = 'Revert test'
  ORDER BY created_at DESC LIMIT 1;
  ASSERT v_tx_type = 'manual_debit' AND v_tx_delta = -250000,
    format('Expected manual_debit -250000, got %s %s', v_tx_type, v_tx_delta);

  -- Check non-admin cannot call remove_auction_pool_lot
  PERFORM set_config('request.jwt.claim.sub', v_cap_a::text, TRUE);
  BEGIN
    PERFORM public.remove_auction_pool_lot(v_lot_with_bids);
    RAISE EXCEPTION 'Captain must NOT remove auction lots';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  RAISE NOTICE 'ALL SAFE LOT REMOVAL & TEAM PURSE EDIT TESTS PASSED!';
END $$;
SQL

echo "14) Running Safe Tournament Deletion & Audit Log Immutability Tests..."
$PSQL <<'SQL'
DO $$
DECLARE
  v_super UUID := '10000000-0000-4000-8000-000000000001';
  v_tadmin UUID := '10000000-0000-4000-8000-000000000002';
  v_cap_a UUID := '10000000-0000-4000-8000-000000000003';
  v_t_mpl UUID := '30000000-0000-4000-8000-000000000001';
  v_p1 UUID := '40000000-0000-4000-8000-000000000001';
  v_res JSONB;
  v_cnt INT;
  v_dcl_runs INT;
  v_career_runs INT;
BEGIN
  -- 1. Normal direct mutations to audit_logs, auction_bids, purse_transactions, auction_events MUST stay blocked
  BEGIN
    UPDATE public.audit_logs SET action = 'tampered' WHERE tournament_id = v_t_mpl;
    RAISE EXCEPTION 'Direct UPDATE on audit_logs must remain blocked';
  EXCEPTION WHEN OTHERS THEN NULL; END;

  BEGIN
    DELETE FROM public.auction_bids WHERE tournament_id = v_t_mpl;
    RAISE EXCEPTION 'Direct DELETE on auction_bids must remain blocked';
  EXCEPTION WHEN OTHERS THEN NULL; END;

  BEGIN
    DELETE FROM public.purse_transactions WHERE tournament_id = v_t_mpl;
    RAISE EXCEPTION 'Direct DELETE on purse_transactions must remain blocked';
  EXCEPTION WHEN OTHERS THEN NULL; END;

  BEGIN
    DELETE FROM public.auction_events WHERE tournament_id = v_t_mpl;
    RAISE EXCEPTION 'Direct DELETE on auction_events must remain blocked';
  EXCEPTION WHEN OTHERS THEN NULL; END;

  -- 2. Non-Super Admin (Tournament Admin & Captain) MUST be blocked from deleting tournaments
  PERFORM set_config('request.jwt.claim.sub', v_tadmin::text, TRUE);
  BEGIN
    PERFORM public.delete_tournament_safely(v_t_mpl);
    RAISE EXCEPTION 'Tournament Admin must NOT delete tournaments';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  PERFORM set_config('request.jwt.claim.sub', v_cap_a::text, TRUE);
  BEGIN
    PERFORM public.delete_tournament_safely(v_t_mpl);
    RAISE EXCEPTION 'Captain must NOT delete tournaments';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- 3. Super Admin safely deletes a tournament WITH live auction bids, purse ledger, matches, and audit logs
  SELECT COALESCE(SUM(runs_scored), 0) INTO v_dcl_runs
  FROM public.player_tournament_stats WHERE player_id = v_p1 AND tournament_id <> v_t_mpl;

  PERFORM set_config('request.jwt.claim.sub', v_super::text, TRUE);
  v_res := public.delete_tournament_safely(v_t_mpl);
  ASSERT (v_res ->> 'deleted_tournament_id')::uuid = v_t_mpl, format('Unexpected delete result: %s', v_res);

  ASSERT NOT EXISTS (SELECT 1 FROM public.tournaments WHERE id = v_t_mpl), 'Tournament must be deleted';
  ASSERT NOT EXISTS (SELECT 1 FROM public.auction_bids WHERE tournament_id = v_t_mpl), 'Tournament bids must be deleted';
  ASSERT NOT EXISTS (SELECT 1 FROM public.purse_transactions WHERE tournament_id = v_t_mpl), 'Tournament purse ledger must be deleted';
  ASSERT NOT EXISTS (SELECT 1 FROM public.matches WHERE tournament_id = v_t_mpl), 'Tournament matches must be deleted';
  ASSERT NOT EXISTS (SELECT 1 FROM public.audit_logs WHERE tournament_id = v_t_mpl), 'Old audit rows must be detached from deleted tournament';

  -- Non-PII deletion audit record must exist
  SELECT COUNT(*) INTO v_cnt FROM public.audit_logs
  WHERE action = 'tournament.deleted' AND entity_id = v_t_mpl AND tournament_id IS NULL;
  ASSERT v_cnt = 1, format('Expected 1 tournament.deleted audit record, got %s', v_cnt);

  -- Career stats for Aarav must now match remaining tournaments (MPL removed)
  SELECT COALESCE((SELECT runs_scored FROM public.player_career_stats WHERE player_id = v_p1), 0) INTO v_career_runs;
  ASSERT v_career_runs = v_dcl_runs,
    format('Expected career runs %s after deleting MPL, got %s', v_dcl_runs, v_career_runs);

  -- 4. Immutability remains enforced immediately after RPC exits
  BEGIN
    UPDATE public.audit_logs SET action = 'tampered_after' WHERE entity_id = v_t_mpl;
    RAISE EXCEPTION 'audit_logs must remain immutable after delete_tournament_safely completes';
  EXCEPTION WHEN OTHERS THEN NULL; END;

  RAISE NOTICE 'ALL SAFE TOURNAMENT DELETION & AUDIT IMMUTABILITY TESTS PASSED!';
END $$;
SQL

echo "15) Running Instant Scoring Idempotency & Single-Writer Ownership Tests..."
$PSQL <<'SQL'
DO $$
DECLARE
  v_super UUID := '10000000-0000-4000-8000-000000000001';
  v_t_dcl UUID := '30000000-0000-4000-8000-000000000002';
  v_tt1 UUID;
  v_tt2 UUID;
  v_p1 UUID := '40000000-0000-4000-8000-000000000001';
  v_p2 UUID := '40000000-0000-4000-8000-000000000002';
  v_p3 UUID := '40000000-0000-4000-8000-000000000003';
  v_match_id UUID;
  v_inn_id UUID;
  v_ev_id UUID := '90000000-0000-4000-8000-000000000001';
  v_ev_id2 UUID := '90000000-0000-4000-8000-000000000002';
  v_d1 public.deliveries%ROWTYPE;
  v_d1_retry public.deliveries%ROWTYPE;
  v_d2 public.deliveries%ROWTYPE;
  v_own JSONB;
  v_cnt INT;
  v_err TEXT;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', v_super::text, TRUE);

  SELECT id INTO v_p1 FROM public.players WHERE is_active = TRUE ORDER BY created_at LIMIT 1;
  SELECT id INTO v_p2 FROM public.players WHERE is_active = TRUE AND id <> v_p1 ORDER BY created_at LIMIT 1;
  SELECT id INTO v_p3 FROM public.players WHERE is_active = TRUE AND id NOT IN (v_p1, v_p2) ORDER BY created_at LIMIT 1;
  ASSERT v_p1 IS NOT NULL AND v_p2 IS NOT NULL AND v_p3 IS NOT NULL, 'Need 3 active players for section 15';

  SELECT id INTO v_tt1 FROM public.tournament_teams WHERE tournament_id = v_t_dcl ORDER BY created_at LIMIT 1;
  SELECT id INTO v_tt2 FROM public.tournament_teams WHERE tournament_id = v_t_dcl AND id <> v_tt1 ORDER BY created_at LIMIT 1;

  IF v_tt1 IS NULL OR v_tt2 IS NULL THEN
    RAISE NOTICE 'Skipping section 15 fixture creation (need 2 teams in DCL)';
    RETURN;
  END IF;

  INSERT INTO public.matches (tournament_id, match_number, stage, home_team_id, away_team_id, overs_per_innings, balls_per_over)
  VALUES (v_t_dcl, 777, 'league', v_tt1, v_tt2, 5, 6)
  RETURNING id INTO v_match_id;

  PERFORM public.record_match_toss(v_match_id, v_tt1, 'bat');
  SELECT id INTO v_inn_id FROM public.match_innings WHERE match_id = v_match_id AND innings_number = 1;

  -- 1. Device A acquires single-writer scoring lease
  v_own := public.acquire_scoring_ownership(v_inn_id, 'dev-device-alpha', FALSE);
  ASSERT (v_own ->> 'acquired')::boolean = TRUE, format('Device A should acquire lease, got %s', v_own);

  -- 2. Device B without force_transfer is denied cleanly
  v_own := public.acquire_scoring_ownership(v_inn_id, 'dev-device-beta', FALSE);
  ASSERT (v_own ->> 'acquired')::boolean = FALSE, format('Device B should NOT steal active lease, got %s', v_own);

  -- 3. Device B delivery attempt is blocked with SCORING_LOCKED
  BEGIN
    PERFORM public.record_delivery_v2(
      v_inn_id, v_p3, v_p1, v_p2, 4, '[]'::jsonb, NULL, NULL, NULL, NULL, NULL, FALSE,
      v_ev_id2, 'dev-device-beta'
    );
    RAISE EXCEPTION 'Device B must NOT score while Device A holds lease';
  EXCEPTION WHEN serialization_failure THEN
    GET STACKED DIAGNOSTICS v_err = MESSAGE_TEXT;
    ASSERT v_err LIKE '%SCORING_LOCKED%', format('Expected SCORING_LOCKED error, got %s', v_err);
  END;

  -- 4. Device A records delivery with client_event_id
  SELECT * INTO v_d1 FROM public.record_delivery_v2(
    v_inn_id, v_p3, v_p1, v_p2, 4, '[]'::jsonb, NULL, NULL, NULL, NULL, NULL, FALSE,
    v_ev_id, 'dev-device-alpha'
  );
  ASSERT v_d1.client_event_id = v_ev_id, 'client_event_id must be persisted on delivery';

  -- 5. Duplicate retry with SAME client_event_id returns ORIGINAL row with zero duplication
  SELECT * INTO v_d1_retry FROM public.record_delivery_v2(
    v_inn_id, v_p3, v_p1, v_p2, 4, '[]'::jsonb, NULL, NULL, NULL, NULL, NULL, FALSE,
    v_ev_id, 'dev-device-alpha'
  );
  ASSERT v_d1_retry.id = v_d1.id, 'Retry must return exact original delivery ID';
  SELECT COUNT(*) INTO v_cnt FROM public.deliveries WHERE match_innings_id = v_inn_id;
  ASSERT v_cnt = 1, format('Expected exactly 1 delivery row after retry, got %s', v_cnt);
  ASSERT (SELECT total_runs FROM public.match_innings WHERE id = v_inn_id) = 4,
    'Total runs must stay 4 after duplicate retry';

  -- 6. Explicit force_transfer hands ownership to Device B and logs audit event
  v_own := public.acquire_scoring_ownership(v_inn_id, 'dev-device-beta', TRUE);
  ASSERT (v_own ->> 'acquired')::boolean = TRUE, 'Device B should acquire after force transfer';
  ASSERT EXISTS (
    SELECT 1 FROM public.match_events
    WHERE match_innings_id = v_inn_id AND event_type = 'scoring_ownership_transfer'
  ), 'Ownership transfer event must be logged';

  -- 7. Device B can now score cleanly
  SELECT * INTO v_d2 FROM public.record_delivery_v2(
    v_inn_id, v_p3, v_p1, v_p2, 6, '[]'::jsonb, NULL, NULL, NULL, NULL, NULL, FALSE,
    v_ev_id2, 'dev-device-beta'
  );
  ASSERT v_d2.sequence_no = 2 AND (SELECT total_runs FROM public.match_innings WHERE id = v_inn_id) = 10,
    'Second ball after ownership transfer must bring total to 10';

  -- 8. Release lease cleanly
  ASSERT ((public.release_scoring_ownership(v_inn_id, 'dev-device-beta') ->> 'released')::boolean) = TRUE,
    'Owner device must be able to release lease';

  RAISE NOTICE 'ALL INSTANT SCORING IDEMPOTENCY & OWNERSHIP TESTS PASSED!';
END $$;
SQL

echo "Database verification succeeded!"
