# CricArena — Multi-Tournament Cricket Management Platform

Enterprise-grade, multi-tournament, multi-season cricket management web application built with **Next.js (App Router)**, **TypeScript**, **Tailwind CSS**, **Supabase (PostgreSQL, Auth, Realtime, Storage)**, **Recharts**, and **Lucide React**.

## Quick Start

```bash
npm install
cp .env.example .env.local
# Populate NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY
npm run dev
```

## Database Setup & Local Verification

All migrations live in `supabase/migrations/`:

1. `00001_extensions_and_core_auth.sql` — Extensions, enums, `users`, `user_profiles`, `roles`, `user_roles`, `audit_logs`, auth sync trigger, and 6 canonical roles.
2. `00002_tournaments_players_teams.sql` — `seasons`, `tournaments`, `tournament_settings`, `tournament_user_roles`, central `players`/`player_profiles` with `pg_trgm` duplicate detection, `tournament_registrations` approval history, `teams`, `tournament_teams`, `team_members`.
3. `00003_auctions_and_purse_ledger.sql` — `auction_sessions`, `auction_settings`, `auction_players`, immutable `auction_bids`, `auction_results`, immutable `purse_transactions` (BIGINT integer paise), and atomic RPCs (`initialize_team_purse`, `add_approved_player_to_auction`, `control_auction_session`, `place_auction_bid`, `finalize_auction_lot`).
4. `00004_matches_scoring_and_stats.sql` — `matches`, `match_innings`, `deliveries`, `delivery_batting`, `delivery_extras`, `delivery_wickets`, `match_adjustments`, `match_events`, derived match/tournament/career stats, `tournament_points_table` (ICC NRR), registration RPCs, `record_delivery`, `correct_delivery`, and deterministic `recalculate_match_stats`.
5. `00005_rls_and_storage.sql` — Row-Level Security enabled on all 35 tables, least-privilege role policies, Storage buckets (`player-avatars`, `team-logos`, `tournament-banners`, `documents`), and Realtime publication.

To verify all migrations, seed data, business rules, and RLS locally against an isolated PostgreSQL instance (requires local PostgreSQL binaries `initdb`, `pg_ctl`, `psql`):

```bash
npm run db:verify
```

## Commands

| Script | Purpose |
|---|---|
| `npm run dev` | Start Next.js development server |
| `npm run build` | Production build verification |
| `npm run typecheck` | Strict TypeScript check |
| `npm run lint` | ESLint check |
| `npm run db:verify` | Apply all migrations + seed + 12 SQL business-rule assertions |

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for full architecture and roadmap details.
