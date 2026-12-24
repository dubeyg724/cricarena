import "server-only";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getCurrentUserContext } from "@/lib/auth/session";
import type { MatchStatus, TournamentFormat, TournamentStatus } from "@/domain/types/database";
import { formatOvers } from "@/lib/cricket/rules";

export type TournamentFilterCategory = "upcoming" | "live" | "completed";

export interface HomepageTournamentCard {
  id: string;
  name: string;
  shortName: string;
  seasonLabel: string;
  format: TournamentFormat;
  oversPerInnings: number;
  status: TournamentStatus;
  category: TournamentFilterCategory;
  statusLabel: string;
  bannerUrl: string | null;
  logoUrl: string | null;
  city: string | null;
  startDate: string | null;
  endDate: string | null;
  teamCount: number;
}

export interface HomepageHighlightStats {
  totalTournaments: number | null;
  registeredPlayers: number | null;
  participatingTeams: number | null;
  completedMatches: number | null;
}

export interface HeroTeamScore {
  name: string;
  shortCode: string;
  score: string;
  overs: string | null;
  isBatting: boolean;
}

export interface HeroMatchCard {
  isDemo: boolean;
  matchId: string | null;
  tournamentName: string;
  matchLabel: string;
  status: MatchStatus | "demo";
  statusLabel: string;
  venue: string | null;
  homeTeam: HeroTeamScore;
  awayTeam: HeroTeamScore;
  summary: string;
}

export interface HomepageData {
  isConnected: boolean;
  isAuthenticated: boolean;
  isSuperAdmin: boolean;
  canCreateTournament: boolean;
  userDisplayName: string | null;
  userEmail: string | null;
  highlights: HomepageHighlightStats;
  tournaments: HomepageTournamentCard[];
  heroMatch: HeroMatchCard;
}

const DEMO_HERO_MATCH: HeroMatchCard = {
  isDemo: true,
  matchId: null,
  tournamentName: "Premier T20 Championship",
  matchLabel: "Demo Preview · Sample Match",
  status: "demo",
  statusLabel: "DEMO PREVIEW",
  venue: "Floodlight Arena",
  homeTeam: {
    name: "Royal Strikers",
    shortCode: "RST",
    score: "168/4",
    overs: "17.3 ov",
    isBatting: true,
  },
  awayTeam: {
    name: "Coastal Titans",
    shortCode: "CTN",
    score: "164/8",
    overs: "20.0 ov",
    isBatting: false,
  },
  summary: "Sample live scorecard layout — real scores sync automatically once matches begin.",
};

function formatMatchStatusLabel(status: MatchStatus): string {
  switch (status) {
    case "live":
      return "LIVE";
    case "innings_break":
      return "INNINGS BREAK";
    case "super_over":
      return "SUPER OVER";
    case "completed":
      return "COMPLETED";
    case "tied":
      return "TIED";
    case "toss_done":
      return "TOSS DONE";
    case "scheduled":
      return "UPCOMING";
    default:
      return status.replaceAll("_", " ").toUpperCase();
  }
}

interface RawMatchRow {
  id: string;
  tournament_id: string;
  match_number: number;
  title: string | null;
  venue: string | null;
  city: string | null;
  status: MatchStatus;
  result_summary: string | null;
  home_team_id: string;
  away_team_id: string;
  balls_per_over: number;
}

interface RawInningsRow {
  innings_number: number;
  batting_team_id: string;
  total_runs: number;
  total_wickets: number;
  total_legal_balls: number;
  status: string;
}

interface RawTeamLookup {
  id: string;
  teams: { name?: string; short_code?: string } | Array<{ name?: string; short_code?: string }> | null;
}

function extractTeamInfo(row: RawTeamLookup | undefined, fallbackName: string, fallbackCode: string) {
  const joined = row?.teams;
  const team = Array.isArray(joined) ? joined[0] : joined;
  return {
    name: team?.name || fallbackName,
    shortCode: team?.short_code || fallbackCode,
  };
}

export async function getHomepageData(): Promise<HomepageData> {
  const connected = isSupabaseConfigured();
  const currentUser = await getCurrentUserContext();

  const canCreateTournament = Boolean(currentUser?.isSuperAdmin);
  const baseUserMeta = {
    isAuthenticated: Boolean(currentUser),
    isSuperAdmin: Boolean(currentUser?.isSuperAdmin),
    canCreateTournament,
    userDisplayName: currentUser?.displayName ?? currentUser?.fullName ?? null,
    userEmail: currentUser?.email ?? null,
  };

  if (!connected) {
    return {
      isConnected: false,
      ...baseUserMeta,
      highlights: {
        totalTournaments: null,
        registeredPlayers: null,
        participatingTeams: null,
        completedMatches: null,
      },
      tournaments: [],
      heroMatch: DEMO_HERO_MATCH,
    };
  }

  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    return {
      isConnected: false,
      ...baseUserMeta,
      highlights: {
        totalTournaments: null,
        registeredPlayers: null,
        participatingTeams: null,
        completedMatches: null,
      },
      tournaments: [],
      heroMatch: DEMO_HERO_MATCH,
    };
  }

  const liveMatchRes = await supabase
    .from("matches")
    .select(
      "id, tournament_id, match_number, title, venue, city, status, result_summary, home_team_id, away_team_id, balls_per_over"
    )
    .in("status", ["live", "innings_break", "super_over"])
    .order("started_at", { ascending: false, nullsFirst: false })
    .limit(1)
    .maybeSingle();

  // Select best real match for Hero scoreboard overlay (live -> recent completed)
  let featuredMatch: RawMatchRow | null = (liveMatchRes.data as RawMatchRow | null) ?? null;

  if (!featuredMatch) {
    const fallbackCompleted = await supabase
      .from("matches")
      .select(
        "id, tournament_id, match_number, title, venue, city, status, result_summary, home_team_id, away_team_id, balls_per_over"
      )
      .in("status", ["completed", "tied"])
      .order("completed_at", { ascending: false, nullsFirst: false })
      .limit(1)
      .maybeSingle();

    featuredMatch = (fallbackCompleted.data as RawMatchRow | null) ?? null;
  }

  let heroMatch: HeroMatchCard = DEMO_HERO_MATCH;

  if (featuredMatch) {
    const [teamsRes, inningsRes, tournamentLookup] = await Promise.all([
      supabase
        .from("tournament_teams")
        .select("id, teams(name, short_code)")
        .in("id", [featuredMatch.home_team_id, featuredMatch.away_team_id]),
      supabase
        .from("match_innings")
        .select(
          "innings_number, batting_team_id, total_runs, total_wickets, total_legal_balls, status"
        )
        .eq("match_id", featuredMatch.id)
        .order("innings_number", { ascending: true }),
      supabase
        .from("tournaments")
        .select("name")
        .eq("id", featuredMatch.tournament_id)
        .maybeSingle()
        .then((r) => (r.data as { name?: string } | null)?.name ?? "Tournament Match"),
    ]);

    const teamRows = (teamsRes.data ?? []) as unknown as RawTeamLookup[];
    const homeLookup = teamRows.find((r) => r.id === featuredMatch!.home_team_id);
    const awayLookup = teamRows.find((r) => r.id === featuredMatch!.away_team_id);
    const homeInfo = extractTeamInfo(homeLookup, "Home Team", "HOM");
    const awayInfo = extractTeamInfo(awayLookup, "Away Team", "AWY");

    const innings = (inningsRes.data ?? []) as RawInningsRow[];
    const homeInnings = innings.find((i) => i.batting_team_id === featuredMatch!.home_team_id);
    const awayInnings = innings.find((i) => i.batting_team_id === featuredMatch!.away_team_id);
    const bpo = featuredMatch.balls_per_over || 6;

    const formatScore = (inn: RawInningsRow | undefined) => {
      if (!inn) return { score: "Yet to bat", overs: null, isBatting: false };
      return {
        score: `${inn.total_runs}/${inn.total_wickets}`,
        overs: `${formatOvers(inn.total_legal_balls, bpo)} ov`,
        isBatting: inn.status === "in_progress" || inn.status === "live",
      };
    };

    const homeScore = formatScore(homeInnings);
    const awayScore = formatScore(awayInnings);

    heroMatch = {
      isDemo: false,
      matchId: featuredMatch.id,
      tournamentName: tournamentLookup,
      matchLabel: featuredMatch.title ?? `Match #${featuredMatch.match_number}`,
      status: featuredMatch.status,
      statusLabel: formatMatchStatusLabel(featuredMatch.status),
      venue: [featuredMatch.venue, featuredMatch.city].filter(Boolean).join(", ") || null,
      homeTeam: {
        ...homeInfo,
        ...homeScore,
      },
      awayTeam: {
        ...awayInfo,
        ...awayScore,
      },
      summary:
        featuredMatch.result_summary ??
        (featuredMatch.status === "live"
          ? "Live ball-by-ball coverage active — click to open scorecard."
          : "Official match scorecard synced from live scoring engine."),
    };
  }

  return {
    isConnected: true,
    ...baseUserMeta,
    highlights: {
      totalTournaments: null,
      registeredPlayers: null,
      participatingTeams: null,
      completedMatches: null,
    },
    tournaments: [],
    heroMatch,
  };
}
