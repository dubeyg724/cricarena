import "server-only";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { DismissalType, ExtraType, MatchStage, MatchStatus, Team } from "@/domain/types/database";
import { formatOvers } from "@/lib/cricket/rules";

export interface MatchListItem {
  id: string;
  tournamentId: string;
  matchNumber: number;
  stage: MatchStage;
  title: string | null;
  homeTeamId: string;
  awayTeamId: string;
  homeTeamName: string;
  homeTeamCode: string;
  homeTeamLogoUrl?: string | null;
  homeTeamColor?: string | null;
  awayTeamName: string;
  awayTeamCode: string;
  awayTeamLogoUrl?: string | null;
  awayTeamColor?: string | null;
  venue: string | null;
  city: string | null;
  scheduledAt: string | null;
  oversPerInnings: number;
  status: MatchStatus;
  resultSummary: string | null;
  umpire1: string | null;
  umpire2: string | null;
  matchReferee: string | null;
}

export interface SquadPlayerOption {
  playerId: string;
  fullName: string;
  playerCode: string;
  tournamentTeamId: string;
}

export interface FallOfWicketDTO {
  wicketNumber: number;
  runsAtFall: number;
  oversDisplay: string;
  dismissedName: string;
}

export interface PartnershipDTO {
  wicketLabel: string;
  batter1Name: string;
  batter2Name: string;
  runs: number;
  balls: number;
}

export interface DeliveryItemDTO {
  id: string;
  clientEventId?: string | null;
  pendingSyncStatus?: "PENDING" | "SYNCING" | "SYNCED" | "FAILED";
  pendingError?: string | null;
  sequenceNo: number;
  overNumber: number;
  ballInOver: number;
  isLegal: boolean;
  isFreeHit: boolean;
  runsOffBat: number;
  extrasRuns: number;
  totalRuns: number;
  strikerId: string;
  strikerName: string;
  nonStrikerId: string;
  bowlerId: string;
  bowlerName: string;
  commentary: string | null;
  extras: Array<{ type: ExtraType; runs: number }>;
  extrasSummary: string;
  isWicket: boolean;
  dismissalType: string | null;
  dismissedPlayerId: string | null;
  dismissedName: string | null;
  fielderId: string | null;
  fielderName: string | null;
  isVoided: boolean;
  scoreAfterRuns: number;
  scoreAfterWickets: number;
  oversAfter: string;
}

export interface InningsScorecardDTO {
  id: string;
  inningsNumber: number;
  inningsType: "regular" | "super_over";
  battingTeamId: string;
  bowlingTeamId: string;
  battingTeamName: string;
  battingTeamCode: string;
  battingTeamLogoUrl: string | null;
  battingTeamColor: string | null;
  bowlingTeamName: string;
  bowlingTeamCode: string;
  status: string;
  targetRuns: number | null;
  totalRuns: number;
  totalWickets: number;
  totalLegalBalls: number;
  extrasTotal: number;
  penaltyRuns: number;
  maxOvers: number;
  currentStrikerId: string | null;
  currentNonStrikerId: string | null;
  currentBowlerId: string | null;
  battingRows: Array<{
    playerId: string;
    fullName: string;
    runs: number;
    ballsFaced: number;
    fours: number;
    sixes: number;
    strikeRate: number;
    isOut: boolean;
    dismissalText: string;
  }>;
  bowlingRows: Array<{
    playerId: string;
    fullName: string;
    oversDisplay: number;
    legalBalls: number;
    maidens: number;
    runsConceded: number;
    wickets: number;
    wides: number;
    noBalls: number;
    economy: number;
  }>;
  recentDeliveries: Array<{
    id: string;
    sequenceNo: number;
    overNumber: number;
    ballInOver: number;
    isLegal: boolean;
    runsOffBat: number;
    extrasRuns: number;
    totalRuns: number;
    commentary: string | null;
    extrasSummary: string;
    isWicket: boolean;
    dismissalType: string | null;
    isVoided: boolean;
  }>;
  allDeliveries: DeliveryItemDTO[];
  lastBallWasNoBall: boolean;
  fallOfWickets: FallOfWicketDTO[];
  partnerships: PartnershipDTO[];
}

export interface MatchFullScorecard {
  match: MatchListItem & {
    tournamentName: string;
    homeTeamLogoUrl: string | null;
    awayTeamLogoUrl: string | null;
    homeTeamColor: string | null;
    awayTeamColor: string | null;
    ballsPerOver: number;
    superOverEnabled: boolean;
    tossWinnerTeamId: string | null;
    tossDecision: "bat" | "bowl" | null;
    winnerTeamId: string | null;
    thirdUmpire: string | null;
  };
  innings: InningsScorecardDTO[];
  homeSquad: SquadPlayerOption[];
  awaySquad: SquadPlayerOption[];
  events: Array<{ id: string; eventType: string; summary: string; createdAt: string }>;
}

export async function listTournamentMatches(tournamentId: string): Promise<MatchListItem[]> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) return [];

  const [mRes, tRes] = await Promise.all([
    supabase
      .from("matches")
      .select(
        "id, tournament_id, match_number, stage, title, home_team_id, away_team_id, venue, city, scheduled_at, overs_per_innings, status, result_summary, umpire_1, umpire_2, match_referee"
      )
      .eq("tournament_id", tournamentId)
      .order("match_number", { ascending: true }),
    supabase.from("tournament_teams").select("id, teams(name, short_code, logo_url, primary_color)").eq("tournament_id", tournamentId),
  ]);

  if (mRes.error) return [];

  const teamMap = new Map<string, { name: string; code: string; logoUrl: string | null; color: string | null }>();
  for (const tt of (tRes.data ?? []) as Array<{
    id: string;
    teams?: { name?: string; short_code?: string; logo_url?: string | null; primary_color?: string | null } | null;
  }>) {
    teamMap.set(tt.id, {
      name: tt.teams?.name ?? "Team",
      code: tt.teams?.short_code ?? "TM",
      logoUrl: tt.teams?.logo_url ?? null,
      color: tt.teams?.primary_color ?? null,
    });
  }

  return (
    (mRes.data ?? []) as Array<{
      id: string;
      tournament_id: string;
      match_number: number;
      stage: MatchStage;
      title: string | null;
      home_team_id: string;
      away_team_id: string;
      venue: string | null;
      city: string | null;
      scheduled_at: string | null;
      overs_per_innings: number;
      status: MatchStatus;
      result_summary: string | null;
      umpire_1: string | null;
      umpire_2: string | null;
      match_referee: string | null;
    }>
  ).map((m) => ({
    id: m.id,
    tournamentId: m.tournament_id,
    matchNumber: m.match_number,
    stage: m.stage,
    title: m.title,
    homeTeamId: m.home_team_id,
    awayTeamId: m.away_team_id,
    homeTeamName: teamMap.get(m.home_team_id)?.name ?? "Home",
    homeTeamCode: teamMap.get(m.home_team_id)?.code ?? "HM",
    homeTeamLogoUrl: teamMap.get(m.home_team_id)?.logoUrl ?? null,
    homeTeamColor: teamMap.get(m.home_team_id)?.color ?? null,
    awayTeamName: teamMap.get(m.away_team_id)?.name ?? "Away",
    awayTeamCode: teamMap.get(m.away_team_id)?.code ?? "AW",
    awayTeamLogoUrl: teamMap.get(m.away_team_id)?.logoUrl ?? null,
    awayTeamColor: teamMap.get(m.away_team_id)?.color ?? null,
    venue: m.venue,
    city: m.city,
    scheduledAt: m.scheduled_at,
    oversPerInnings: m.overs_per_innings,
    status: m.status,
    resultSummary: m.result_summary,
    umpire1: m.umpire_1,
    umpire2: m.umpire_2,
    matchReferee: m.match_referee,
  }));
}

export async function createMatch(input: {
  tournamentId: string;
  matchNumber: number;
  stage: MatchStage;
  title?: string;
  homeTeamId: string;
  awayTeamId: string;
  venue?: string;
  city?: string;
  scheduledAt?: string;
  oversPerInnings: number;
  ballsPerOver: number;
  superOverEnabled: boolean;
  umpire1?: string;
  umpire2?: string;
  thirdUmpire?: string;
  matchReferee?: string;
}) {
  const supabase = await createServerSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured.");
  const { data: userRes } = await supabase.auth.getUser();

  const { data, error } = await supabase
    .from("matches")
    .insert({
      tournament_id: input.tournamentId,
      match_number: input.matchNumber,
      stage: input.stage,
      title: input.title || null,
      home_team_id: input.homeTeamId,
      away_team_id: input.awayTeamId,
      venue: input.venue || null,
      city: input.city || null,
      scheduled_at: input.scheduledAt ? new Date(input.scheduledAt).toISOString() : null,
      overs_per_innings: input.oversPerInnings,
      balls_per_over: input.ballsPerOver,
      super_over_enabled: input.superOverEnabled,
      umpire_1: input.umpire1 || null,
      umpire_2: input.umpire2 || null,
      third_umpire: input.thirdUmpire || null,
      match_referee: input.matchReferee || null,
      created_by: userRes.user?.id ?? null,
    })
    .select("*")
    .single();

  if (error) throw new Error(error.message);
  return data;
}

export async function getMatchFullScorecard(matchId: string): Promise<MatchFullScorecard | null> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) return null;

  const { data: m, error: mErr } = await supabase
    .from("matches")
    .select(
      "id, tournament_id, match_number, stage, title, home_team_id, away_team_id, venue, city, scheduled_at, overs_per_innings, balls_per_over, super_over_enabled, status, result_summary, toss_winner_team_id, toss_decision, winner_team_id, umpire_1, umpire_2, third_umpire, match_referee"
    )
    .eq("id", matchId)
    .maybeSingle();
  if (mErr || !m) return null;

  const fetchDeliveries = async () => {
    const primaryDelRes = await supabase
      .from("deliveries")
      .select(
        "id, match_innings_id, sequence_no, over_number, ball_in_over, bowler_id, striker_id, non_striker_id, is_legal_delivery, is_free_hit, runs_off_bat, extras_runs, total_runs, commentary, is_voided, client_event_id"
      )
      .eq("match_id", matchId)
      .order("sequence_no", { ascending: true });

    // Graceful fallback if migration 00019 hasn't been applied yet
    if (primaryDelRes.error?.message?.includes("client_event_id")) {
      const fallbackRes = await supabase
        .from("deliveries")
        .select(
          "id, match_innings_id, sequence_no, over_number, ball_in_over, bowler_id, striker_id, non_striker_id, is_legal_delivery, is_free_hit, runs_off_bat, extras_runs, total_runs, commentary, is_voided"
        )
        .eq("match_id", matchId)
        .order("sequence_no", { ascending: true });
      return (fallbackRes.data ?? []).map((row) => ({
        ...(row as unknown as Record<string, unknown>),
        client_event_id: null,
      }));
    }
    return (primaryDelRes.data ?? []) as unknown as Array<Record<string, unknown>>;
  };

  const [teamsRes, membersRes, innRes, batRes, bowlRes, delRows, eventsRes, tournRes] =
    await Promise.all([
      supabase
        .from("tournament_teams")
        .select("id, teams(name, short_code, logo_url, primary_color)")
        .eq("tournament_id", m.tournament_id),
      supabase
        .from("team_members")
        .select("tournament_team_id, player_id, players(full_name, player_code)")
        .in("tournament_team_id", [m.home_team_id, m.away_team_id])
        .eq("is_active", true),
      supabase
        .from("match_innings")
        .select(
          "id, innings_number, innings_type, batting_team_id, bowling_team_id, status, target_runs, total_runs, total_wickets, total_legal_balls, extras_total, penalty_runs, max_overs, current_striker_id, current_non_striker_id, current_bowler_id"
        )
        .eq("match_id", matchId)
        .order("innings_number", { ascending: true }),
      supabase
        .from("player_match_batting_stats")
        .select(
          "match_innings_id, player_id, runs, balls_faced, fours, sixes, strike_rate, is_out, dismissal_text, players(full_name)"
        )
        .eq("match_id", matchId)
        .order("batting_order", { ascending: true }),
      supabase
        .from("player_match_bowling_stats")
        .select(
          "match_innings_id, player_id, overs_display, legal_balls, maidens, runs_conceded, wickets, wides, no_balls, economy, players(full_name)"
        )
        .eq("match_id", matchId),
      fetchDeliveries(),
      supabase
        .from("match_events")
        .select("id, event_type, summary, created_at")
        .eq("match_id", matchId)
        .order("created_at", { ascending: false })
        .limit(25),
      supabase
        .from("tournaments")
        .select("name")
        .eq("id", m.tournament_id)
        .maybeSingle(),
    ]);
  const delRes = { data: delRows };

  const deliveryIds = ((delRes.data ?? []) as Array<{ id: string }>).map((d) => d.id);
  const [extrasRes, wktRes] =
    deliveryIds.length > 0
      ? await Promise.all([
          supabase
            .from("delivery_extras")
            .select("delivery_id, extra_type, runs")
            .in("delivery_id", deliveryIds),
          supabase
            .from("delivery_wickets")
            .select("delivery_id, dismissed_player_id, dismissal_type, fielder_id")
            .in("delivery_id", deliveryIds),
        ])
      : [{ data: [] }, { data: [] }];

  const teamMap = new Map<string, { name: string; code: string; logoUrl: string | null; color: string | null }>();
  for (const tt of (teamsRes.data ?? []) as unknown as Array<{ id: string; teams?: Team | null }>) {
    teamMap.set(tt.id, {
      name: tt.teams?.name ?? "Team",
      code: tt.teams?.short_code ?? "TM",
      logoUrl: tt.teams?.logo_url ?? null,
      color: tt.teams?.primary_color ?? null,
    });
  }

  const playerNameMap = new Map<string, string>();
  const homeSquad: SquadPlayerOption[] = [];
  const awaySquad: SquadPlayerOption[] = [];
  for (const tm of (membersRes.data ?? []) as Array<{
    tournament_team_id: string;
    player_id: string;
    players?: { full_name?: string; player_code?: string } | null;
  }>) {
    const fullName = tm.players?.full_name ?? "Player";
    playerNameMap.set(tm.player_id, fullName);
    const opt = {
      playerId: tm.player_id,
      fullName,
      playerCode: tm.players?.player_code ?? "",
      tournamentTeamId: tm.tournament_team_id,
    };
    if (tm.tournament_team_id === m.home_team_id) homeSquad.push(opt);
    else awaySquad.push(opt);
  }

  const extrasByDel = new Map<string, Array<{ type: ExtraType; runs: number }>>();
  for (const ex of (extrasRes.data ?? []) as Array<{ delivery_id: string; extra_type: ExtraType; runs: number }>) {
    const list = extrasByDel.get(ex.delivery_id) ?? [];
    list.push({ type: ex.extra_type, runs: ex.runs });
    extrasByDel.set(ex.delivery_id, list);
  }

  const wktByDel = new Map<string, { dismissedPlayerId: string; dismissalType: string; fielderId: string | null }>();
  for (const w of (wktRes.data ?? []) as Array<{
    delivery_id: string;
    dismissed_player_id: string;
    dismissal_type: string;
    fielder_id: string | null;
  }>) {
    wktByDel.set(w.delivery_id, {
      dismissedPlayerId: w.dismissed_player_id,
      dismissalType: w.dismissal_type,
      fielderId: w.fielder_id ?? null,
    });
  }

  const bpo = Number(m.balls_per_over ?? 6);

  const innings: InningsScorecardDTO[] = (
    (innRes.data ?? []) as Array<{
      id: string;
      innings_number: number;
      innings_type: "regular" | "super_over";
      batting_team_id: string;
      bowling_team_id: string;
      status: string;
      target_runs: number | null;
      total_runs: number;
      total_wickets: number;
      total_legal_balls: number;
      extras_total: number;
      penalty_runs: number;
      max_overs: number;
      current_striker_id: string | null;
      current_non_striker_id: string | null;
      current_bowler_id: string | null;
    }>
  ).map((inn) => {
    const innDels = ((delRes.data ?? []) as Array<{
      id: string;
      match_innings_id: string;
      sequence_no: number;
      over_number: number;
      ball_in_over: number;
      bowler_id: string;
      striker_id: string;
      non_striker_id: string;
      is_legal_delivery: boolean;
      is_free_hit: boolean;
      runs_off_bat: number;
      extras_runs: number;
      total_runs: number;
      commentary: string | null;
      is_voided: boolean;
      client_event_id?: string | null;
    }>).filter((d) => d.match_innings_id === inn.id);

    // Deterministically derive Fall of Wickets, Partnerships & running delivery scores from active deliveries
    const fallOfWickets: FallOfWicketDTO[] = [];
    const partnerships: PartnershipDTO[] = [];
    const allDeliveriesAsc: DeliveryItemDTO[] = [];
    let runningRuns = 0;
    let runningLegalBalls = 0;
    let runningWkts = 0;
    let standRuns = 0;
    let standBalls = 0;
    let standP1 = "";
    let standP2 = "";
    let lastActiveWasNoBall = false;

    for (const d of innDels) {
      const ex = extrasByDel.get(d.id) ?? [];
      const wkt = wktByDel.get(d.id);
      if (!d.is_voided) {
        if (!standP1) {
          standP1 = playerNameMap.get(d.striker_id) ?? "Batter 1";
          standP2 = playerNameMap.get(d.non_striker_id) ?? "Batter 2";
        }
        runningRuns += d.total_runs;
        standRuns += d.total_runs;
        if (d.is_legal_delivery) {
          runningLegalBalls += 1;
          standBalls += 1;
        }
        lastActiveWasNoBall = ex.some((e) => e.type === "no_ball");
        if (wkt && wkt.dismissalType !== "retired_hurt") {
          runningWkts += 1;
          fallOfWickets.push({
            wicketNumber: runningWkts,
            runsAtFall: runningRuns,
            oversDisplay: formatOvers(runningLegalBalls, bpo),
            dismissedName: playerNameMap.get(wkt.dismissedPlayerId) ?? "Batter",
          });
          partnerships.push({
            wicketLabel: `Wkt ${runningWkts}`,
            batter1Name: standP1,
            batter2Name: standP2,
            runs: standRuns,
            balls: standBalls,
          });
          standRuns = 0;
          standBalls = 0;
          standP1 = "";
          standP2 = "";
        }
      }

      allDeliveriesAsc.push({
        id: d.id,
        clientEventId: d.client_event_id ?? null,
        sequenceNo: d.sequence_no,
        overNumber: d.over_number,
        ballInOver: d.ball_in_over,
        isLegal: d.is_legal_delivery,
        isFreeHit: Boolean(d.is_free_hit),
        runsOffBat: d.runs_off_bat,
        extrasRuns: d.extras_runs,
        totalRuns: d.total_runs,
        strikerId: d.striker_id,
        strikerName: playerNameMap.get(d.striker_id) ?? "Batter",
        nonStrikerId: d.non_striker_id,
        bowlerId: d.bowler_id,
        bowlerName: playerNameMap.get(d.bowler_id) ?? "Bowler",
        commentary: d.commentary,
        extras: ex,
        extrasSummary: ex
          .map((e) =>
            `${e.runs}${
              e.type === "wide"
                ? "wd"
                : e.type === "no_ball"
                  ? "nb"
                  : e.type === "leg_bye"
                    ? "lb"
                    : e.type === "bye"
                      ? "b"
                      : "pen"
            }`
          )
          .join("+"),
        isWicket: Boolean(wkt),
        dismissalType: wkt?.dismissalType ?? null,
        dismissedPlayerId: wkt?.dismissedPlayerId ?? null,
        dismissedName: wkt ? playerNameMap.get(wkt.dismissedPlayerId) ?? "Batter" : null,
        fielderId: wkt?.fielderId ?? null,
        fielderName: wkt?.fielderId ? playerNameMap.get(wkt.fielderId) ?? "Fielder" : null,
        isVoided: d.is_voided,
        scoreAfterRuns: runningRuns,
        scoreAfterWickets: runningWkts,
        oversAfter: formatOvers(runningLegalBalls, bpo),
      });
    }

    if (standP1 && (standRuns > 0 || standBalls > 0)) {
      partnerships.push({
        wicketLabel: `Unbroken`,
        batter1Name: standP1,
        batter2Name: standP2,
        runs: standRuns,
        balls: standBalls,
      });
    }

    const allDeliveries = [...allDeliveriesAsc].reverse();

    return {
      id: inn.id,
      inningsNumber: inn.innings_number,
      inningsType: inn.innings_type,
      battingTeamId: inn.batting_team_id,
      bowlingTeamId: inn.bowling_team_id,
      battingTeamName: teamMap.get(inn.batting_team_id)?.name ?? "Batting Team",
      battingTeamCode: teamMap.get(inn.batting_team_id)?.code ?? "BAT",
      battingTeamLogoUrl: teamMap.get(inn.batting_team_id)?.logoUrl ?? null,
      battingTeamColor: teamMap.get(inn.batting_team_id)?.color ?? null,
      bowlingTeamName: teamMap.get(inn.bowling_team_id)?.name ?? "Bowling Team",
      bowlingTeamCode: teamMap.get(inn.bowling_team_id)?.code ?? "BWL",
      status: inn.status,
      targetRuns: inn.target_runs,
      totalRuns: inn.total_runs,
      totalWickets: inn.total_wickets,
      totalLegalBalls: inn.total_legal_balls,
      extrasTotal: inn.extras_total,
      penaltyRuns: inn.penalty_runs,
      maxOvers: inn.max_overs,
      currentStrikerId: inn.current_striker_id,
      currentNonStrikerId: inn.current_non_striker_id,
      currentBowlerId: inn.current_bowler_id,
      battingRows: ((batRes.data ?? []) as Array<{
        match_innings_id: string;
        player_id: string;
        runs: number;
        balls_faced: number;
        fours: number;
        sixes: number;
        strike_rate: number;
        is_out: boolean;
        dismissal_text: string | null;
        players?: { full_name?: string } | null;
      }>)
        .filter((b) => b.match_innings_id === inn.id)
        .map((b) => ({
          playerId: b.player_id,
          fullName: b.players?.full_name ?? playerNameMap.get(b.player_id) ?? "Batter",
          runs: b.runs,
          ballsFaced: b.balls_faced,
          fours: b.fours,
          sixes: b.sixes,
          strikeRate: Number(b.strike_rate),
          isOut: b.is_out,
          dismissalText: b.dismissal_text ?? "not out",
        })),
      bowlingRows: ((bowlRes.data ?? []) as Array<{
        match_innings_id: string;
        player_id: string;
        overs_display: number;
        legal_balls: number;
        maidens: number;
        runs_conceded: number;
        wickets: number;
        wides: number;
        no_balls: number;
        economy: number;
        players?: { full_name?: string } | null;
      }>)
        .filter((bw) => bw.match_innings_id === inn.id)
        .map((bw) => ({
          playerId: bw.player_id,
          fullName: bw.players?.full_name ?? playerNameMap.get(bw.player_id) ?? "Bowler",
          oversDisplay: Number(bw.overs_display),
          legalBalls: bw.legal_balls,
          maidens: bw.maidens,
          runsConceded: bw.runs_conceded,
          wickets: bw.wickets,
          wides: bw.wides,
          noBalls: bw.no_balls,
          economy: Number(bw.economy),
        })),
      recentDeliveries: allDeliveries.slice(0, 24).map((d) => ({
        id: d.id,
        sequenceNo: d.sequenceNo,
        overNumber: d.overNumber,
        ballInOver: d.ballInOver,
        isLegal: d.isLegal,
        runsOffBat: d.runsOffBat,
        extrasRuns: d.extrasRuns,
        totalRuns: d.totalRuns,
        commentary: d.commentary,
        extrasSummary: d.extrasSummary,
        isWicket: d.isWicket,
        dismissalType: d.dismissalType,
        isVoided: d.isVoided,
      })),
      allDeliveries,
      lastBallWasNoBall: lastActiveWasNoBall,
      fallOfWickets,
      partnerships,
    };
  });

  return {
    match: {
      id: m.id,
      tournamentId: m.tournament_id,
      tournamentName: (tournRes.data as { name?: string } | null)?.name ?? "Tournament",
      matchNumber: m.match_number,
      stage: m.stage as MatchStage,
      title: m.title,
      homeTeamId: m.home_team_id,
      awayTeamId: m.away_team_id,
      homeTeamName: teamMap.get(m.home_team_id)?.name ?? "Home",
      homeTeamCode: teamMap.get(m.home_team_id)?.code ?? "HM",
      homeTeamLogoUrl: teamMap.get(m.home_team_id)?.logoUrl ?? null,
      homeTeamColor: teamMap.get(m.home_team_id)?.color ?? null,
      awayTeamName: teamMap.get(m.away_team_id)?.name ?? "Away",
      awayTeamCode: teamMap.get(m.away_team_id)?.code ?? "AW",
      awayTeamLogoUrl: teamMap.get(m.away_team_id)?.logoUrl ?? null,
      awayTeamColor: teamMap.get(m.away_team_id)?.color ?? null,
      venue: m.venue,
      city: m.city,
      scheduledAt: m.scheduled_at,
      oversPerInnings: m.overs_per_innings,
      ballsPerOver: bpo,
      superOverEnabled: m.super_over_enabled,
      status: m.status as MatchStatus,
      resultSummary: m.result_summary,
      tossWinnerTeamId: m.toss_winner_team_id,
      tossDecision: m.toss_decision,
      winnerTeamId: m.winner_team_id,
      umpire1: m.umpire_1,
      umpire2: m.umpire_2,
      thirdUmpire: m.third_umpire,
      matchReferee: m.match_referee,
    },
    innings,
    homeSquad,
    awaySquad,
    events: ((eventsRes.data ?? []) as Array<{ id: string; event_type: string; summary: string; created_at: string }>).map(
      (e) => ({
        id: e.id,
        eventType: e.event_type,
        summary: e.summary,
        createdAt: e.created_at,
      })
    ),
  };
}

export async function recordMatchToss(input: {
  matchId: string;
  tossWinnerTeamId: string;
  tossDecision: "bat" | "bowl";
}) {
  const supabase = await createServerSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured.");
  const { error } = await supabase.rpc("record_match_toss", {
    p_match_id: input.matchId,
    p_toss_winner_team_id: input.tossWinnerTeamId,
    p_toss_decision: input.tossDecision,
  });
  if (error) throw new Error(error.message);
}

export async function setInningsCreasePlayers(input: {
  matchInningsId: string;
  strikerId: string;
  nonStrikerId: string;
  bowlerId: string | null;
}) {
  const supabase = await createServerSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured.");
  const { error } = await supabase.rpc("set_innings_crease_players", {
    p_match_innings_id: input.matchInningsId,
    p_striker_id: input.strikerId,
    p_non_striker_id: input.nonStrikerId,
    p_bowler_id: input.bowlerId ?? null,
  });
  if (error) throw new Error(error.message);
}

export async function recordDeliveryV2(input: {
  matchInningsId: string;
  bowlerId: string;
  strikerId: string;
  nonStrikerId: string;
  runsOffBat: number;
  extras: Array<{ type: ExtraType; runs: number }>;
  dismissalType?: DismissalType | null;
  dismissedPlayerId?: string | null;
  fielderId?: string | null;
  assistFielderId?: string | null;
  commentary?: string;
  isFreeHit?: boolean;
  clientEventId?: string;
  deviceId?: string;
}) {
  const supabase = await createServerSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured.");
  const payload: Record<string, unknown> = {
    p_match_innings_id: input.matchInningsId,
    p_bowler_id: input.bowlerId,
    p_striker_id: input.strikerId,
    p_non_striker_id: input.nonStrikerId,
    p_runs_off_bat: input.runsOffBat,
    p_extras: input.extras,
    p_dismissal_type: input.dismissalType ?? null,
    p_dismissed_player_id: input.dismissedPlayerId ?? null,
    p_fielder_id: input.fielderId ?? null,
    p_assist_fielder_id: input.assistFielderId ?? null,
    p_commentary: input.commentary ?? null,
    p_is_free_hit: input.isFreeHit ?? false,
  };
  if (input.clientEventId) payload.p_client_event_id = input.clientEventId;
  if (input.deviceId) payload.p_device_id = input.deviceId;

  const { data, error } = await supabase.rpc("record_delivery_v2", payload);
  if (!error) return data;

  // Graceful fallback if migration 00019 (14-arg idempotent record_delivery_v2)
  // has not been applied to production Supabase yet.
  const isMissingNewParams =
    (input.clientEventId || input.deviceId) &&
    (error.message.includes("record_delivery_v2") &&
      (error.message.includes("schema cache") ||
        error.message.includes("p_client_event_id") ||
        error.message.includes("p_device_id")));

  if (isMissingNewParams) {
    const legacyPayload = {
      p_match_innings_id: input.matchInningsId,
      p_bowler_id: input.bowlerId,
      p_striker_id: input.strikerId,
      p_non_striker_id: input.nonStrikerId,
      p_runs_off_bat: input.runsOffBat,
      p_extras: input.extras,
      p_dismissal_type: input.dismissalType ?? null,
      p_dismissed_player_id: input.dismissedPlayerId ?? null,
      p_fielder_id: input.fielderId ?? null,
      p_assist_fielder_id: input.assistFielderId ?? null,
      p_commentary: input.commentary ?? null,
      p_is_free_hit: input.isFreeHit ?? false,
    };
    const fallback = await supabase.rpc("record_delivery_v2", legacyPayload);
    if (fallback.error) throw new Error(fallback.error.message);
    return fallback.data;
  }

  throw new Error(error.message);
}

export async function undoLastDelivery(matchInningsId: string, reason?: string) {
  const supabase = await createServerSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured.");
  const { error } = await supabase.rpc("undo_last_delivery", {
    p_match_innings_id: matchInningsId,
    p_reason: reason ?? "Scorer undo last ball",
  });
  if (error) throw new Error(error.message);
}

export async function recordPenaltyRuns(matchInningsId: string, runs: number, reason: string) {
  const supabase = await createServerSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured.");
  const { error } = await supabase.rpc("record_penalty_runs", {
    p_match_innings_id: matchInningsId,
    p_runs: runs,
    p_reason: reason,
  });
  if (error) throw new Error(error.message);
}

export async function endMatchInnings(matchInningsId: string) {
  const supabase = await createServerSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured.");
  const { error } = await supabase.rpc("end_match_innings", {
    p_match_innings_id: matchInningsId,
  });
  if (error) throw new Error(error.message);
}

export async function completeMatch(input: {
  matchId: string;
  status: "completed" | "tied" | "no_result" | "abandoned";
  winnerTeamId?: string | null;
  resultSummary: string;
  winMarginRuns?: number | null;
  winMarginWickets?: number | null;
}) {
  const supabase = await createServerSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured.");
  const { error } = await supabase.rpc("complete_match", {
    p_match_id: input.matchId,
    p_status: input.status,
    p_winner_team_id: input.winnerTeamId ?? null,
    p_result_summary: input.resultSummary,
    p_win_margin_runs: input.winMarginRuns ?? null,
    p_win_margin_wickets: input.winMarginWickets ?? null,
  });
  if (error) throw new Error(error.message);
}
