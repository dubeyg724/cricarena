# CricArena — Production Deployment & Operations Guide

## 1. Environment Variables

Configure these in your hosting provider (Vercel, Fly.io, Railway, or Docker):

| Variable | Visibility | Purpose |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Public | Supabase project API URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public | Supabase anonymous key (enforced by RLS) |
| `SUPABASE_SERVICE_ROLE_KEY` | **Server-only** | Privileged admin operations (never prefix with `NEXT_PUBLIC_`) |
| `NEXT_PUBLIC_APP_URL` | Public | Canonical production URL for auth redirects |
| `NEXT_PUBLIC_DEFAULT_CURRENCY` | Public | `INR` (all monetary columns stored as integer paise) |

## 2. Database Migration Deployment Order

Apply all 11 migrations in strict numerical order:

1. `00001_extensions_and_core_auth.sql`
2. `00002_tournaments_players_teams.sql`
3. `00003_auctions_and_purse_ledger.sql`
4. `00004_matches_scoring_and_stats.sql`
5. `00005_rls_and_storage.sql`
6. `00006_auth_user_management_rpcs.sql`
7. `00007_phase2_registration_and_player_rls.sql`
8. `00008_phase3_team_leadership_and_auction_config.sql`
9. `00009_phase4_live_auction_engine.sql`
10. `00010_phase5_scoring_engine_enhancements.sql`
11. `00011_phase6_analytics_and_awards.sql`

> Do **not** run `supabase/seed.sql` in production.

## 3. Supabase Dashboard Checklist

- **Authentication → URL Configuration**: Add production `https://<domain>/auth/callback` to Redirect URLs.
- **Realtime → Replication**: Confirm `auction_sessions`, `auction_players`, `auction_bids`, `auction_results`, `auction_events`, `matches`, `match_innings`, `deliveries`, and `tournament_points_table` are enabled.
- **Storage**: Verify buckets `player-avatars`, `team-logos`, `tournament-banners`, and `documents` exist with RLS policies applied.
- **First Super Admin**: Sign up normally, then grant `super_admin` once via SQL Editor (`INSERT INTO public.user_roles ...`).

## 4. Security Verification

- HTTP security headers configured in `next.config.ts`: `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`.
- RLS enabled on **36/36** public tables.
- Formula-injection protection applied in `/api/exports/csv`.
- Direct client writes blocked on `auction_bids`, `auction_results`, `auction_events`, `purse_transactions`, `audit_logs`, and all derived stat tables.
- Service-role client (`src/lib/supabase/admin.ts`) imports `server-only`.

## 5. Pre-Deploy Verification Commands

```bash
npm run db:verify
npm run typecheck
npm run lint
npm run build
```
