# CricArena — Architecture & Engineering Specification

## 1. Architectural Overview

CricArena is a multi-tournament, multi-season cricket management platform built on **Next.js App Router (TypeScript)**, **Tailwind CSS**, and **Supabase (PostgreSQL, Auth, Realtime, Storage)**.

### Layer Separation

```
src/
├── app/                     # Next.js App Router pages, layouts, API route handlers
│   ├── (public)/            # Public tournament portal, fixtures, live scores, leaderboards
│   ├── (auth)/              # Sign in, sign up, password reset
│   ├── (dashboard)/         # Authenticated role-scoped dashboard shell
│   │   ├── dashboard/       # Role-aware command center (Recharts analytics)
│   │   ├── tournaments/     # Tournaments & seasons CRUD, settings, registrations
│   │   ├── players/         # Central player registry, duplicate detection, career stats
│   │   ├── teams/           # Franchises, tournament teams, captains, squads, purse ledger
│   │   ├── auctions/        # Auction configuration & real-time live bidding room
│   │   ├── matches/         # Scheduling, live scorer console, full scorecards
│   │   ├── stats/           # Tournament & career leaderboards, points tables
│   │   ├── reports/         # Financial purse reports, registration summaries, exports
│   │   └── admin/           # Users, role assignments, immutable audit logs
│   └── actions/             # Next.js Server Actions (thin auth + Zod validation + service calls)
├── components/
│   ├── ui/                  # Reusable design-system primitives (Button, Card, Badge, Table, Dialog, etc.)
│   ├── layout/              # Responsive Sidebar, Topbar, Mobile nav, Tournament switcher
│   ├── charts/              # Recharts data visualization components
│   ├── auction/             # Real-time auction room UI (mobile-friendly)
│   └── scoring/             # Ball-by-ball scorer pad (tablet-friendly)
├── lib/
│   ├── supabase/            # Browser client, SSR server client, middleware/proxy helper, admin client
│   ├── currency/            # Integer paise <-> INR (₹) formatting & parsing (zero float math)
│   ├── auth/                # Session resolution, RBAC permission guards
│   ├── cricket/             # Pure cricket rule engine (overs, NRR, strike rotation, dismissal types)
│   └── utils.ts             # Class merging, date formatting, error helpers
├── domain/
│   ├── schemas/             # Zod validation schemas for every domain
│   ├── repositories/        # Supabase PostgreSQL data-access repositories (server-only)
│   ├── services/            # Domain business logic orchestrating repositories & RPCs
│   └── types/               # Strict TypeScript domain & database row types
└── proxy.ts                 # Session refresh & route protection boundary
```

### Security Boundaries

1. **Zero Service-Role Exposure**: `src/lib/supabase/admin.ts` imports `server-only` and reads `SUPABASE_SERVICE_ROLE_KEY`. It is never imported by any client component.
2. **Row-Level Security Everywhere**: Every table in `public` has RLS enabled. Direct client mutations on sensitive financial/auction/scoring tables (`auction_bids`, `auction_results`, `purse_transactions`, derived stats, `audit_logs`) are denied; mutations flow through atomic `SECURITY DEFINER` PostgreSQL RPC functions that verify caller identity and role inside the transaction.
3. **Immutable Ledgers**: Database triggers actively forbid `UPDATE` and `DELETE` on `auction_bids` and `purse_transactions`. Corrections append explicit compensating entries.
4. **Integer Paise Money Representation**: Every monetary column ends in `_paise` and uses `BIGINT` (`1 INR = 100 paise`). No `FLOAT`, `REAL`, or `NUMERIC` currency arithmetic exists in the database or frontend.
5. **Central Player Identity**: `players` and `player_profiles` are global and never duplicated across tournaments. `tournament_registrations` links `(tournament_id, player_id)` uniquely.

## 2. Database Entity Groups (35 Tables)

| Domain | Tables |
|---|---|
| Identity & RBAC | `users`, `user_profiles`, `roles`, `user_roles`, `tournament_user_roles`, `audit_logs` |
| Tournaments & Seasons | `seasons`, `tournaments`, `tournament_settings` |
| Players & Registrations | `players`, `player_profiles`, `tournament_registrations` |
| Teams & Squads | `teams`, `tournament_teams`, `team_members` |
| Auctions & Purse Ledger | `auction_sessions`, `auction_settings`, `auction_players`, `auction_bids`, `auction_results`, `purse_transactions` |
| Matches & Ball-by-Ball Scoring | `matches`, `match_innings`, `deliveries`, `delivery_batting`, `delivery_extras`, `delivery_wickets`, `match_adjustments`, `match_events` |
| Derived Statistics | `player_match_batting_stats`, `player_match_bowling_stats`, `player_match_fielding_stats`, `player_tournament_stats`, `player_career_stats`, `tournament_points_table` |

## 3. Atomic PostgreSQL RPCs

- `register_player_for_tournament(...)` — Reuses central player profile, detects duplicates, prevents duplicate registration in same tournament.
- `review_tournament_registration(...)` — Admin-only approve/reject/withdraw with audit log.
- `detect_duplicate_players(...)` — Trigram similarity + exact email/phone/DOB match detection.
- `initialize_team_purse(...)` — Credits immutable `initial_allocation` to `purse_transactions`.
- `add_approved_player_to_auction(...)` — Hard gate requiring `approved` registration status.
- `place_auction_bid(...)` — Row-locked atomic bidding enforcing session state, captain authority, base price, fixed increment, anti-self-outbid, squad size, remaining purse, and optimistic sequence check.
- `control_auction_session(...)` — Start, pause, resume, complete.
- `finalize_auction_lot(...)` — Sold (sole moment purse is deducted!), unsold, withdrawn, reopen, or audited manual resolution.
- `record_delivery(...)` — Ordered delivery event + batting/extras/wickets + innings snapshot update.
- `correct_delivery(...)` — Non-destructive void/supersede + replacement + automatic full stats recalculation.
- `recalculate_match_stats(...)` — Recomputes match batting/bowling/fielding stats, cascades to tournament stats, career stats, and points table (with ICC NRR).

## 4. Phased Implementation Roadmap

- **Phase 1 (Current)**: Project foundation, design system, modular Next.js architecture, complete normalized PostgreSQL schema (all 35 tables), constraints, indexes, triggers, atomic RPCs, RLS policies, Storage buckets, Realtime publication, seed data, and DB + build verification.
- **Phase 2**: Authentication flows, user/role administration UI, tournament & season CRUD, central player directory with duplicate detection, self-registration & approval queue.
- **Phase 3**: Teams, captains, franchise reuse, squad viewer, purse transaction ledger UI, reports.
- **Phase 4**: Auction configuration console & real-time live bidding room (Supabase Realtime + countdown timer + audio/visual cues + mobile captain controls).
- **Phase 5**: Match scheduler, tablet-friendly live ball-by-ball scorer console, score correction workflow, full public scorecards & super over UI.
- **Phase 6**: Live leaderboards, career profile pages, Recharts analytics dashboards, CSV/PDF export reports, end-to-end Playwright testing.
