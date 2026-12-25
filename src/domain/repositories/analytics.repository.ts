import "server-only";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { formatOvers } from "@/lib/cricket/rules";
import type { Team } from "@/domain/types/database";

export interface PlayerStatRow {
  playerId: string;
  playerCode: string;
  fullName: string;
  tournamentsPlayed?: number;
  matchesPlayed: number;
  battingInnings: number;
  notOuts: number;
  runsScored: number;
  ballsFaced: number;
  highestScore: number;
  highestScoreNotOut: boolean;
  battingAverage: number;
  battingStrikeRate: number;
  fours: number;
  sixes: number;
  fifties: number;
  hundreds: number;
  bowlingInnings: number;
  legalBallsBowled: number;
  oversBowled: number;
  maidens: number;
  runsConceded: number;
  wickets: number;
  bowlingAverage: number;
  bowlingEconomy: number;
  bowlingStrikeRate: number;
  bestBowlingWickets: number;
  bestBowlingRuns: number;
  catches: number;
  runOuts: number;
  stumpings: number;
  mvpPoints: number;
}

export interface PointsTableRow {
  position: number;
  tournamentTeamId: string;
  teamName: string;
  shortCode: string;
  played: number;
  won: number;
  lost: number;
  tied: number;
  noResult: number;
  points: number;
  runsScored: number;
  oversFacedDisplay: string;
  runsConceded: number;
  oversBowledDisplay: string;
  netRunRate: number;
}

export interface TeamExpenditureRow {
  tournamentTeamId: string;
  teamName: string;
  shortCode: string;
  initialPursePaise: number;
  spentPursePaise: number;
  remainingPursePaise: number;
  utilizationPct: number;
  squadCount: number;
}

export interface AuctionPurchaseRow {
  id: string;
  playerName: string;
  playerCode: string;
  teamName: string;
  teamCode: string;
  finalPricePaise: number;
  outcome: string;
  resolvedAt: string;
}

export interface MatchHistoryRow {
  id: string;
  matchNumber: number;
  title: string | null;
  venue: string | null;
  status: string;
  resultSummary: string | null;
  isVerified: boolean;
  completedAt: string | null;
}

export interface PlayerAwardDTO {
  awardTitle: string;
  badgeLabel: string;
  playerId: string;
  playerName: string;
  playerCode: string;
  metricDisplay: string;
}

export interface TournamentAnalyticsBundle {
  tournamentStats: PlayerStatRow[];
  careerStats: PlayerStatRow[];
  pointsTable: PointsTableRow[];
  awards: PlayerAwardDTO[];
  matchHistory: MatchHistoryRow[];
  teamExpenditure: TeamExpenditureRow[];
  auctionPurchases: AuctionPurchaseRow[];
}

function computeMvp(s: {
  runs: number;
  fours: number;
  sixes: number;
  wickets: number;
  catches: number;
  stumpings: number;
  runOuts: number;
}): number {
  return s.runs + s.fours + s.sixes * 2 + s.wickets * 20 + s.catches * 10 + s.stumpings * 12 + s.runOuts * 12;
}

function mapStatRow(
  raw: Record<string, unknown>,
  playerInfo: { player_code?: string; full_name?: string } | null
): PlayerStatRow {
  const runs = Number(raw.runs_scored ?? 0);
  const fours = Number(raw.fours ?? 0);
  const sixes = Number(raw.sixes ?? 0);
  const wickets = Number(raw.wickets ?? 0);
  const catches = Number(raw.catches ?? 0);
  const runOuts = Number(raw.run_outs ?? 0);
  const stumpings = Number(raw.stumpings ?? 0);
  return {
    playerId: String(raw.player_id),
    playerCode: playerInfo?.player_code ?? "",
    fullName: playerInfo?.full_name ?? "Player",
    tournamentsPlayed: raw.tournaments_played != null ? Number(raw.tournaments_played) : undefined,
    matchesPlayed: Number(raw.matches_played ?? 0),
    battingInnings: Number(raw.batting_innings ?? 0),
    notOuts: Number(raw.not_outs ?? 0),
    runsScored: runs,
    ballsFaced: Number(raw.balls_faced ?? 0),
    highestScore: Number(raw.highest_score ?? 0),
    highestScoreNotOut: Boolean(raw.highest_score_not_out),
    battingAverage: Number(raw.batting_average ?? 0),
    battingStrikeRate: Number(raw.batting_strike_rate ?? 0),
    fours,
    sixes,
    fifties: Number(raw.fifties ?? 0),
    hundreds: Number(raw.hundreds ?? 0),
    bowlingInnings: Number(raw.bowling_innings ?? 0),
    legalBallsBowled: Number(raw.legal_balls_bowled ?? 0),
    oversBowled: Number(raw.overs_bowled ?? 0),
    maidens: Number(raw.maidens ?? 0),
    runsConceded: Number(raw.runs_conceded ?? 0),
    wickets,
    bowlingAverage: Number(raw.bowling_average ?? 0),
    bowlingEconomy: Number(raw.bowling_economy ?? 0),
    bowlingStrikeRate: Number(raw.bowling_strike_rate ?? 0),
    bestBowlingWickets: Number(raw.best_bowling_wickets ?? 0),
    bestBowlingRuns: Number(raw.best_bowling_runs ?? 0),
    catches,
    runOuts,
    stumpings,
    mvpPoints: computeMvp({ runs, fours, sixes, wickets, catches, stumpings, runOuts }),
  };
}

export async function getTournamentAnalytics(
  tournamentId: string
): Promise<TournamentAnalyticsBundle> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    return {
      tournamentStats: [],
      careerStats: [],
      pointsTable: [],
      awards: [],
      matchHistory: [],
      teamExpenditure: [],
      auctionPurchases: [],
    };
  }

  const statCols =
    "player_id, matches_played, batting_innings, not_outs, runs_scored, balls_faced, highest_score, highest_score_not_out, batting_average, batting_strike_rate, fours, sixes, fifties, hundreds, bowling_innings, legal_balls_bowled, overs_bowled, maidens, runs_conceded, wickets, bowling_average, bowling_economy, bowling_strike_rate, best_bowling_wickets, best_bowling_runs, catches, run_outs, stumpings";

  const [tStatsRes, cStatsRes, ptRes, teamsRes, membersRes, historyRes, resultsRes] =
    await Promise.all([
      supabase
        .from("player_tournament_stats")
        .select(`${statCols}, players(player_code, full_name)`)
        .eq("tournament_id", tournamentId),
      supabase
        .from("player_career_stats")
        .select(`${statCols}, tournaments_played, players(player_code, full_name)`)
        .order("runs_scored", { ascending: false })
        .limit(100),
      supabase
        .from("tournament_points_table")
        .select(
          "position, tournament_team_id, matches_played, won, lost, tied, no_result, points, runs_scored, balls_faced, runs_conceded, balls_bowled, net_run_rate, tournament_teams(teams(name, short_code))"
        )
        .eq("tournament_id", tournamentId)
        .order("position", { ascending: true }),
      supabase
        .from("tournament_teams")
        .select("id, initial_purse_paise, spent_purse_paise, remaining_purse_paise, teams(name, short_code)")
        .eq("tournament_id", tournamentId),
      supabase.from("team_members").select("tournament_team_id").eq("tournament_id", tournamentId).eq("is_active", true),
      supabase
        .from("matches")
        .select("id, match_number, title, venue, status, result_summary, is_verified, completed_at")
        .eq("tournament_id", tournamentId)
        .in("status", ["completed", "tied", "no_result", "abandoned"])
        .order("match_number", { ascending: false }),
      supabase
        .from("auction_results")
        .select("id, final_price_paise, outcome, resolved_at, players(full_name, player_code), tournament_teams(teams(name, short_code))")
        .eq("tournament_id", tournamentId)
        .eq("is_active_result", true)
        .in("outcome", ["sold", "manual_sold"])
        .order("final_price_paise", { ascending: false }),
    ]);

  const tournamentStats = ((tStatsRes.data ?? []) as Array<Record<string, unknown>>).map((r) =>
    mapStatRow(r, r.players as { player_code?: string; full_name?: string } | null)
  );

  const careerStats = ((cStatsRes.data ?? []) as Array<Record<string, unknown>>).map((r) =>
    mapStatRow(r, r.players as { player_code?: string; full_name?: string } | null)
  );

  const pointsTable: PointsTableRow[] = (
    (ptRes.data ?? []) as unknown as Array<{
      position: number;
      tournament_team_id: string;
      matches_played: number;
      won: number;
      lost: number;
      tied: number;
      no_result: number;
      points: number;
      runs_scored: number;
      balls_faced: number;
      runs_conceded: number;
      balls_bowled: number;
      net_run_rate: number;
      tournament_teams?: { teams?: { name?: string; short_code?: string } | null } | null;
    }>
  ).map((r) => ({
    position: r.position,
    tournamentTeamId: r.tournament_team_id,
    teamName: r.tournament_teams?.teams?.name ?? "Team",
    shortCode: r.tournament_teams?.teams?.short_code ?? "TM",
    played: r.matches_played,
    won: r.won,
    lost: r.lost,
    tied: r.tied,
    noResult: r.no_result,
    points: r.points,
    runsScored: r.runs_scored,
    oversFacedDisplay: formatOvers(r.balls_faced, 6),
    runsConceded: r.runs_conceded,
    oversBowledDisplay: formatOvers(r.balls_bowled, 6),
    netRunRate: Number(r.net_run_rate),
  }));

  // Compute deterministic Player Awards
  const awards: PlayerAwardDTO[] = [];
  const topBat = [...tournamentStats].sort((a, b) => b.runsScored - a.runsScored || b.battingStrikeRate - a.battingStrikeRate)[0];
  if (topBat && topBat.runsScored > 0) {
    awards.push({
      awardTitle: "Orange Cap",
      badgeLabel: "Most Runs",
      playerId: topBat.playerId,
      playerName: topBat.fullName,
      playerCode: topBat.playerCode,
      metricDisplay: `${topBat.runsScored} runs (SR ${topBat.battingStrikeRate.toFixed(1)})`,
    });
  }
  const topBowl = [...tournamentStats].sort((a, b) => b.wickets - a.wickets || a.bowlingEconomy - b.bowlingEconomy)[0];
  if (topBowl && topBowl.wickets > 0) {
    awards.push({
      awardTitle: "Purple Cap",
      badgeLabel: "Most Wickets",
      playerId: topBowl.playerId,
      playerName: topBowl.fullName,
      playerCode: topBowl.playerCode,
      metricDisplay: `${topBowl.wickets} wkts (Econ ${topBowl.bowlingEconomy.toFixed(2)})`,
    });
  }
  const topField = [...tournamentStats].sort(
    (a, b) => b.catches + b.runOuts + b.stumpings - (a.catches + a.runOuts + a.stumpings)
  )[0];
  if (topField && topField.catches + topField.runOuts + topField.stumpings > 0) {
    awards.push({
      awardTitle: "Best Fielder",
      badgeLabel: "Fielding Impact",
      playerId: topField.playerId,
      playerName: topField.fullName,
      playerCode: topField.playerCode,
      metricDisplay: `${topField.catches + topField.runOuts + topField.stumpings} dismissals`,
    });
  }
  const mvp = [...tournamentStats].sort((a, b) => b.mvpPoints - a.mvpPoints)[0];
  if (mvp && mvp.mvpPoints > 0) {
    awards.push({
      awardTitle: "Tournament MVP",
      badgeLabel: "Most Valuable",
      playerId: mvp.playerId,
      playerName: mvp.fullName,
      playerCode: mvp.playerCode,
      metricDisplay: `${mvp.mvpPoints} MVP pts`,
    });
  }

  const squadCounts = new Map<string, number>();
  for (const m of (membersRes.data ?? []) as Array<{ tournament_team_id: string }>) {
    squadCounts.set(m.tournament_team_id, (squadCounts.get(m.tournament_team_id) ?? 0) + 1);
  }

  const teamExpenditure: TeamExpenditureRow[] = (
    (teamsRes.data ?? []) as unknown as Array<{
      id: string;
      initial_purse_paise: number;
      spent_purse_paise: number;
      remaining_purse_paise: number;
      teams?: Team | null;
    }>
  ).map((t) => {
    const initial = Number(t.initial_purse_paise ?? 0);
    const spent = Number(t.spent_purse_paise ?? 0);
    return {
      tournamentTeamId: t.id,
      teamName: t.teams?.name ?? "Team",
      shortCode: t.teams?.short_code ?? "TM",
      initialPursePaise: initial,
      spentPursePaise: spent,
      remainingPursePaise: Number(t.remaining_purse_paise ?? 0),
      utilizationPct: initial > 0 ? Math.round((spent / initial) * 100) : 0,
      squadCount: squadCounts.get(t.id) ?? 0,
    };
  });

  const auctionPurchases: AuctionPurchaseRow[] = (
    (resultsRes.data ?? []) as unknown as Array<{
      id: string;
      final_price_paise: number;
      outcome: string;
      resolved_at: string;
      players?: { full_name?: string; player_code?: string } | null;
      tournament_teams?: { teams?: { name?: string; short_code?: string } | null } | null;
    }>
  ).map((r) => ({
    id: r.id,
    playerName: r.players?.full_name ?? "Player",
    playerCode: r.players?.player_code ?? "",
    teamName: r.tournament_teams?.teams?.name ?? "Team",
    teamCode: r.tournament_teams?.teams?.short_code ?? "TM",
    finalPricePaise: Number(r.final_price_paise ?? 0),
    outcome: r.outcome,
    resolvedAt: r.resolved_at,
  }));

  const matchHistory: MatchHistoryRow[] = (
    (historyRes.data ?? []) as Array<{
      id: string;
      match_number: number;
      title: string | null;
      venue: string | null;
      status: string;
      result_summary: string | null;
      is_verified: boolean;
      completed_at: string | null;
    }>
  ).map((m) => ({
    id: m.id,
    matchNumber: m.match_number,
    title: m.title,
    venue: m.venue,
    status: m.status,
    resultSummary: m.result_summary,
    isVerified: Boolean(m.is_verified),
    completedAt: m.completed_at,
  }));

  return {
    tournamentStats,
    careerStats,
    pointsTable,
    awards,
    matchHistory,
    teamExpenditure,
    auctionPurchases,
  };
}
