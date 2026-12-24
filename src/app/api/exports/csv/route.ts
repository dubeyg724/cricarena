import { NextResponse } from "next/server";
import { getTournamentAnalytics } from "@/domain/repositories/analytics.repository";
import { formatINR } from "@/lib/currency/inr";

function csvCell(value: string | number | boolean | null | undefined): string {
  const raw = value === null || value === undefined ? "" : String(value);
  // Mitigate spreadsheet formula injection (CWE-1236)
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${neutralized.replaceAll('"', '""')}"`;
}

function toCsv(headers: string[], rows: Array<Array<string | number | boolean | null | undefined>>): string {
  return [
    headers.map(csvCell).join(","),
    ...rows.map((r) => r.map(csvCell).join(",")),
  ].join("\r\n");
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const type = searchParams.get("type") ?? "batting";
  const tournamentId = searchParams.get("tournament") ?? "";

  if (!tournamentId) {
    return NextResponse.json({ error: "Missing tournament parameter." }, { status: 400 });
  }

  const bundle = await getTournamentAnalytics(tournamentId);
  let csv = "";
  let filename = `cricarena-${type}.csv`;

  switch (type) {
    case "batting":
      csv = toCsv(
        ["Code", "Player", "Matches", "Innings", "Not Outs", "Runs", "Balls", "HS", "Avg", "SR", "4s", "6s", "50s", "100s"],
        bundle.tournamentStats
          .sort((a, b) => b.runsScored - a.runsScored)
          .map((s) => [
            s.playerCode, s.fullName, s.matchesPlayed, s.battingInnings, s.notOuts,
            s.runsScored, s.ballsFaced, `${s.highestScore}${s.highestScoreNotOut ? "*" : ""}`,
            s.battingAverage.toFixed(2), s.battingStrikeRate.toFixed(2),
            s.fours, s.sixes, s.fifties, s.hundreds,
          ])
      );
      break;

    case "bowling":
      csv = toCsv(
        ["Code", "Player", "Matches", "Overs", "Maidens", "Runs", "Wickets", "Avg", "Econ", "SR", "Best"],
        bundle.tournamentStats
          .sort((a, b) => b.wickets - a.wickets)
          .map((s) => [
            s.playerCode, s.fullName, s.matchesPlayed, s.oversBowled, s.maidens,
            s.runsConceded, s.wickets, s.bowlingAverage.toFixed(2), s.bowlingEconomy.toFixed(2),
            s.bowlingStrikeRate.toFixed(2), `${s.bestBowlingWickets}/${s.bestBowlingRuns}`,
          ])
      );
      break;

    case "fielding":
      csv = toCsv(
        ["Code", "Player", "Matches", "Catches", "Run Outs", "Stumpings", "Total"],
        bundle.tournamentStats
          .map((s) => [
            s.playerCode, s.fullName, s.matchesPlayed, s.catches, s.runOuts, s.stumpings,
            s.catches + s.runOuts + s.stumpings,
          ])
      );
      break;

    case "points":
      csv = toCsv(
        ["Pos", "Team", "Code", "P", "W", "L", "T", "NR", "Pts", "RS", "OF", "RC", "OB", "NRR"],
        bundle.pointsTable.map((r) => [
          r.position, r.teamName, r.shortCode, r.played, r.won, r.lost, r.tied, r.noResult,
          r.points, r.runsScored, r.oversFacedDisplay, r.runsConceded, r.oversBowledDisplay,
          r.netRunRate.toFixed(4),
        ])
      );
      break;

    case "career":
      csv = toCsv(
        ["Code", "Player", "Tournaments", "Matches", "Runs", "Avg", "SR", "Wickets", "Econ", "Catches", "Stumpings", "Run Outs"],
        bundle.careerStats.map((s) => [
          s.playerCode, s.fullName, s.tournamentsPlayed ?? 0, s.matchesPlayed,
          s.runsScored, s.battingAverage.toFixed(2), s.battingStrikeRate.toFixed(2),
          s.wickets, s.bowlingEconomy.toFixed(2), s.catches, s.stumpings, s.runOuts,
        ])
      );
      break;

    case "auction":
      csv = toCsv(
        ["Team", "Code", "Initial Purse", "Spent", "Remaining", "Utilization %", "Squad Size"],
        bundle.teamExpenditure.map((t) => [
          t.teamName, t.shortCode, formatINR(t.initialPursePaise), formatINR(t.spentPursePaise),
          formatINR(t.remainingPursePaise), `${t.utilizationPct}%`, t.squadCount,
        ])
      );
      filename = "cricarena-auction-expenditure.csv";
      break;

    default:
      return NextResponse.json({ error: "Invalid export type." }, { status: 400 });
  }

  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
