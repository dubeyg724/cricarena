import "server-only";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { MatchSummary, PlatformOverview } from "@/domain/types/database";
import { listPendingRegistrations, listTournaments } from "@/domain/repositories/tournaments.repository";
import { listRecentAuditLogs } from "@/domain/repositories/users.repository";

const ROLE_SUMMARY: PlatformOverview["roleSummary"] = [
  { code: "super_admin", name: "Global Super Admin", scope: "All tournaments, users & system config" },
  { code: "tournament_admin", name: "Tournament Admin", scope: "Assigned tournaments & approvals" },
  { code: "captain", name: "Team Captain", scope: "Own team squad & assigned tournament" },
  { code: "player", name: "Player", scope: "Profile, self-registration & stats" },
  { code: "scorer", name: "Match Scorer", scope: "Assigned match scoring permissions" },
  { code: "public_viewer", name: "Public Viewer", scope: "Published matches & leaderboards" },
];

/**
 * Fetches live platform overview counts, upcoming matches, and recent activity
 * from Supabase PostgreSQL without substituting static mock records.
 */
export async function getPlatformOverview(): Promise<PlatformOverview> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    return {
      isConnected: false,
      tournamentCount: 0,
      liveTournamentCount: 0,
      playerCount: 0,
      teamCount: 0,
      upcomingMatchesCount: 0,
      pendingRegistrationsCount: 0,
      totalMatchesCount: 0,
      liveMatchesCount: 0,
      tournaments: [],
      pendingRegistrations: [],
      upcomingMatches: [],
      recentActivity: [],
      roleSummary: ROLE_SUMMARY,
    };
  }

  const [
    tournaments,
    pendingRegistrations,
    playerCountRes,
    teamCountRes,
    pendingCountRes,
    matchCountRes,
    liveMatchesRes,
    upcomingMatchesRes,
    recentLogs,
  ] = await Promise.all([
    listTournaments(),
    listPendingRegistrations(8),
    supabase.from("players").select("*", { count: "exact", head: true }),
    supabase.from("teams").select("*", { count: "exact", head: true }),
    supabase.from("tournament_registrations").select("*", { count: "exact", head: true }).eq("status", "pending"),
    supabase.from("matches").select("*", { count: "exact", head: true }),
    supabase.from("matches").select("*", { count: "exact", head: true }).eq("status", "live"),
    supabase
      .from("matches")
      .select("*")
      .in("status", ["scheduled", "toss_done"])
      .order("scheduled_at", { ascending: true })
      .limit(6),
    listRecentAuditLogs(10),
  ]);

  const upcomingMatches = (upcomingMatchesRes.data ?? []) as MatchSummary[];

  return {
    isConnected: true,
    tournamentCount: tournaments.length,
    liveTournamentCount: tournaments.filter((t) => t.status === "live" || t.status === "auction_live").length,
    playerCount: playerCountRes.count ?? 0,
    teamCount: teamCountRes.count ?? 0,
    upcomingMatchesCount: upcomingMatches.length,
    pendingRegistrationsCount: pendingCountRes.count ?? 0,
    totalMatchesCount: matchCountRes.count ?? 0,
    liveMatchesCount: liveMatchesRes.count ?? 0,
    tournaments,
    pendingRegistrations,
    upcomingMatches,
    recentActivity: recentLogs.map((l) => ({
      id: l.id,
      action: l.action,
      entityType: l.entityType,
      createdAt: l.createdAt,
    })),
    roleSummary: ROLE_SUMMARY,
  };
}
