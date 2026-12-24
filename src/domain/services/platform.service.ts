import "server-only";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { listRecentActivitySummary } from "@/domain/repositories/users.repository";

export interface DashboardOverview {
  isConnected: boolean;
  activeTournamentsCount: number;
  registeredPlayersCount: number;
  registeredTeamsCount: number;
  liveMatchesCount: number;
  recentActivity: Array<{
    id: string;
    action: string;
    entityType: string;
    createdAt: string;
  }>;
}

const ACTIVE_TOURNAMENT_STATUSES = [
  "registration_open",
  "registration_closed",
  "auction_scheduled",
  "auction_live",
  "upcoming",
  "live",
] as const;

const LIVE_MATCH_STATUSES = ["live", "innings_break", "super_over"] as const;

/**
 * Fetches minimal dashboard summary counts and the latest 5 audit entries.
 * Uses head-only count queries and explicit columns to avoid over-fetching.
 */
export async function getDashboardOverview(): Promise<DashboardOverview> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    return {
      isConnected: false,
      activeTournamentsCount: 0,
      registeredPlayersCount: 0,
      registeredTeamsCount: 0,
      liveMatchesCount: 0,
      recentActivity: [],
    };
  }

  const [
    activeTournamentsRes,
    playersRes,
    teamsRes,
    liveMatchesRes,
    recentActivity,
  ] = await Promise.all([
    supabase
      .from("tournaments")
      .select("id", { count: "exact", head: true })
      .in("status", ACTIVE_TOURNAMENT_STATUSES),
    supabase
      .from("players")
      .select("id", { count: "exact", head: true })
      .eq("is_active", true),
    supabase.from("teams").select("id", { count: "exact", head: true }),
    supabase
      .from("matches")
      .select("id", { count: "exact", head: true })
      .in("status", LIVE_MATCH_STATUSES),
    listRecentActivitySummary(5),
  ]);

  return {
    isConnected: true,
    activeTournamentsCount: activeTournamentsRes.count ?? 0,
    registeredPlayersCount: playersRes.count ?? 0,
    registeredTeamsCount: teamsRes.count ?? 0,
    liveMatchesCount: liveMatchesRes.count ?? 0,
    recentActivity,
  };
}
