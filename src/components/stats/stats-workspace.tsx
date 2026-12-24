"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Award,
  CheckCircle2,
  Download,
  Printer,
  Trophy,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { TournamentAnalyticsBundle } from "@/domain/repositories/analytics.repository";
import type { Tournament } from "@/domain/types/database";
import { formatDate } from "@/lib/utils";

interface StatsWorkspaceProps {
  tournaments: Tournament[];
  selectedTournamentId: string;
  bundle: TournamentAnalyticsBundle;
}

export function StatsWorkspace({
  tournaments,
  selectedTournamentId,
  bundle,
}: StatsWorkspaceProps) {
  const router = useRouter();
  const [tab, setTab] = React.useState<
    "points" | "batting" | "bowling" | "fielding" | "career" | "history"
  >("points");

  const battingSorted = React.useMemo(
    () =>
      [...bundle.tournamentStats]
        .filter((s) => s.battingInnings > 0)
        .sort((a, b) => b.runsScored - a.runsScored || b.battingStrikeRate - a.battingStrikeRate),
    [bundle.tournamentStats]
  );

  const bowlingSorted = React.useMemo(
    () =>
      [...bundle.tournamentStats]
        .filter((s) => s.bowlingInnings > 0)
        .sort((a, b) => b.wickets - a.wickets || a.bowlingEconomy - b.bowlingEconomy),
    [bundle.tournamentStats]
  );

  const fieldingSorted = React.useMemo(
    () =>
      [...bundle.tournamentStats]
        .filter((s) => s.catches + s.runOuts + s.stumpings > 0)
        .sort(
          (a, b) =>
            b.catches + b.runOuts + b.stumpings - (a.catches + a.runOuts + a.stumpings)
        ),
    [bundle.tournamentStats]
  );

  const exportType = tab === "history" ? "points" : tab;

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        {tournaments.length > 0 ? (
          <select
            aria-label="Select tournament"
            value={selectedTournamentId}
            onChange={(e) => router.push(`/stats?tournament=${e.target.value}`)}
            className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-900"
          >
            {tournaments.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.season_label})
              </option>
            ))}
          </select>
        ) : <span />}

        {selectedTournamentId ? (
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={`/api/exports/csv?type=${exportType}&tournament=${selectedTournamentId}`}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </a>
            <Button size="sm" variant="navy" onClick={() => window.print()}>
              <Printer className="h-3.5 w-3.5" />
              Print / PDF
            </Button>
          </div>
        ) : null}
      </div>

      {/* Player Awards Strip */}
      {bundle.awards.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {bundle.awards.map((award) => (
            <Card key={award.awardTitle} className="border-emerald-200/80 bg-gradient-to-br from-[#0a1628] to-[#112544] text-white">
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
                    {award.awardTitle}
                  </span>
                  <Award className="h-4 w-4 text-emerald-400" />
                </div>
                <Link
                  href={`/players/${award.playerId}`}
                  className="mt-1.5 block text-base font-bold hover:text-emerald-300"
                >
                  {award.playerName}
                </Link>
                <p className="mt-0.5 text-xs text-slate-300">{award.metricDisplay}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : null}

      {/* Tabs */}
      <div className="no-print flex flex-wrap gap-1 rounded-lg border border-slate-200 bg-white p-1">
        {[
          { id: "points", label: "Points Table & NRR" },
          { id: "batting", label: "Batting Leaderboard" },
          { id: "bowling", label: "Bowling Leaderboard" },
          { id: "fielding", label: "Fielding Leaderboard" },
          { id: "career", label: "Career Stats" },
          { id: "history", label: "Match History" },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id as typeof tab)}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
              tab === item.id ? "bg-[#0a1628] text-white" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Points Table */}
      {tab === "points" ? (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Trophy className="h-4 w-4 text-emerald-600" />
                Points Table (ICC Net Run Rate)
              </CardTitle>
              <CardDescription>
                All-out innings count full quota of overs in NRR calculation
              </CardDescription>
            </CardHeader>
            <CardContent className="overflow-x-auto p-0">
              {bundle.pointsTable.length === 0 ? (
                <p className="p-8 text-center text-xs text-slate-500">No standings computed yet.</p>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Pos</th>
                      <th className="px-4 py-3">Team</th>
                      <th className="px-3 py-3 text-right">P</th>
                      <th className="px-3 py-3 text-right">W</th>
                      <th className="px-3 py-3 text-right">L</th>
                      <th className="px-3 py-3 text-right">T</th>
                      <th className="px-3 py-3 text-right">NR</th>
                      <th className="px-3 py-3 text-right">Pts</th>
                      <th className="px-4 py-3 text-right">NRR</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {bundle.pointsTable.map((r) => (
                      <tr key={r.tournamentTeamId}>
                        <td className="tabular-nums px-4 py-3 font-bold text-[#0a1628]">{r.position}</td>
                        <td className="px-4 py-3 font-semibold text-slate-900">
                          {r.teamName}{" "}
                          <span className="text-[11px] font-normal text-slate-500">({r.shortCode})</span>
                        </td>
                        <td className="tabular-nums px-3 py-3 text-right">{r.played}</td>
                        <td className="tabular-nums px-3 py-3 text-right text-emerald-700 font-semibold">{r.won}</td>
                        <td className="tabular-nums px-3 py-3 text-right">{r.lost}</td>
                        <td className="tabular-nums px-3 py-3 text-right">{r.tied}</td>
                        <td className="tabular-nums px-3 py-3 text-right">{r.noResult}</td>
                        <td className="tabular-nums px-3 py-3 text-right font-extrabold text-[#0a1628]">{r.points}</td>
                        <td className={`tabular-nums px-4 py-3 text-right font-semibold ${r.netRunRate >= 0 ? "text-emerald-700" : "text-rose-700"}`}>
                          {r.netRunRate >= 0 ? "+" : ""}
                          {r.netRunRate.toFixed(3)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </CardContent>
          </Card>

          {battingSorted.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle>Top Run Scorers Chart</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="h-60 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={battingSorted.slice(0, 8)}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                      <XAxis dataKey="fullName" tick={{ fontSize: 11, fill: "#475569" }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#475569" }} />
                      <Tooltip contentStyle={{ backgroundColor: "#0a1628", color: "#fff", borderRadius: 8 }} />
                      <Bar dataKey="runsScored" name="Runs" fill="#10b981" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}

      {/* Batting Leaderboard */}
      {tab === "batting" ? (
        <Card>
          <CardHeader><CardTitle>Batting Leaderboard</CardTitle></CardHeader>
          <CardContent className="overflow-x-auto p-0">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Player</th>
                  <th className="px-3 py-3 text-right">M</th>
                  <th className="px-3 py-3 text-right">Inn</th>
                  <th className="px-3 py-3 text-right">NO</th>
                  <th className="px-3 py-3 text-right">Runs</th>
                  <th className="px-3 py-3 text-right">HS</th>
                  <th className="px-3 py-3 text-right">Avg</th>
                  <th className="px-3 py-3 text-right">SR</th>
                  <th className="px-3 py-3 text-right">4s</th>
                  <th className="px-3 py-3 text-right">6s</th>
                  <th className="px-3 py-3 text-right">50s/100s</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {battingSorted.map((s) => (
                  <tr key={s.playerId}>
                    <td className="px-4 py-2.5 font-semibold text-[#0a1628]">
                      <Link href={`/players/${s.playerId}`} className="hover:underline">{s.fullName}</Link>
                    </td>
                    <td className="tabular-nums px-3 py-2.5 text-right">{s.matchesPlayed}</td>
                    <td className="tabular-nums px-3 py-2.5 text-right">{s.battingInnings}</td>
                    <td className="tabular-nums px-3 py-2.5 text-right">{s.notOuts}</td>
                    <td className="tabular-nums px-3 py-2.5 text-right font-bold text-emerald-700">{s.runsScored}</td>
                    <td className="tabular-nums px-3 py-2.5 text-right">{s.highestScore}{s.highestScoreNotOut ? "*" : ""}</td>
                    <td className="tabular-nums px-3 py-2.5 text-right">{s.battingAverage.toFixed(2)}</td>
                    <td className="tabular-nums px-3 py-2.5 text-right">{s.battingStrikeRate.toFixed(2)}</td>
                    <td className="tabular-nums px-3 py-2.5 text-right">{s.fours}</td>
                    <td className="tabular-nums px-3 py-2.5 text-right">{s.sixes}</td>
                    <td className="tabular-nums px-3 py-2.5 text-right">{s.fifties}/{s.hundreds}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      ) : null}

      {/* Bowling Leaderboard */}
      {tab === "bowling" ? (
        <Card>
          <CardHeader><CardTitle>Bowling Leaderboard</CardTitle></CardHeader>
          <CardContent className="overflow-x-auto p-0">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Player</th>
                  <th className="px-3 py-3 text-right">M</th>
                  <th className="px-3 py-3 text-right">O</th>
                  <th className="px-3 py-3 text-right">Mdn</th>
                  <th className="px-3 py-3 text-right">R</th>
                  <th className="px-3 py-3 text-right">W</th>
                  <th className="px-3 py-3 text-right">Econ</th>
                  <th className="px-3 py-3 text-right">Avg</th>
                  <th className="px-3 py-3 text-right">SR</th>
                  <th className="px-4 py-3 text-right">Best</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {bowlingSorted.map((s) => (
                  <tr key={s.playerId}>
                    <td className="px-4 py-2.5 font-semibold text-[#0a1628]">
                      <Link href={`/players/${s.playerId}`} className="hover:underline">{s.fullName}</Link>
                    </td>
                    <td className="tabular-nums px-3 py-2.5 text-right">{s.matchesPlayed}</td>
                    <td className="tabular-nums px-3 py-2.5 text-right">{s.oversBowled}</td>
                    <td className="tabular-nums px-3 py-2.5 text-right">{s.maidens}</td>
                    <td className="tabular-nums px-3 py-2.5 text-right">{s.runsConceded}</td>
                    <td className="tabular-nums px-3 py-2.5 text-right font-bold text-emerald-700">{s.wickets}</td>
                    <td className="tabular-nums px-3 py-2.5 text-right">{s.bowlingEconomy.toFixed(2)}</td>
                    <td className="tabular-nums px-3 py-2.5 text-right">{s.bowlingAverage.toFixed(2)}</td>
                    <td className="tabular-nums px-3 py-2.5 text-right">{s.bowlingStrikeRate.toFixed(2)}</td>
                    <td className="tabular-nums px-4 py-2.5 text-right font-medium">{s.bestBowlingWickets}/{s.bestBowlingRuns}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      ) : null}

      {/* Fielding Leaderboard */}
      {tab === "fielding" ? (
        <Card>
          <CardHeader><CardTitle>Fielding Leaderboard</CardTitle></CardHeader>
          <CardContent className="overflow-x-auto p-0">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Player</th>
                  <th className="px-3 py-3 text-right">Catches</th>
                  <th className="px-3 py-3 text-right">Run Outs</th>
                  <th className="px-3 py-3 text-right">Stumpings</th>
                  <th className="px-4 py-3 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {fieldingSorted.map((s) => (
                  <tr key={s.playerId}>
                    <td className="px-4 py-2.5 font-semibold text-[#0a1628]">{s.fullName}</td>
                    <td className="tabular-nums px-3 py-2.5 text-right">{s.catches}</td>
                    <td className="tabular-nums px-3 py-2.5 text-right">{s.runOuts}</td>
                    <td className="tabular-nums px-3 py-2.5 text-right">{s.stumpings}</td>
                    <td className="tabular-nums px-4 py-2.5 text-right font-bold text-emerald-700">
                      {s.catches + s.runOuts + s.stumpings}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      ) : null}

      {/* Career Stats Across ALL Tournaments */}
      {tab === "career" ? (
        <Card>
          <CardHeader>
            <CardTitle>Overall Career Player Statistics</CardTitle>
            <CardDescription>Aggregated across all tournaments from central unique player IDs</CardDescription>
          </CardHeader>
          <CardContent className="overflow-x-auto p-0">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Player</th>
                  <th className="px-3 py-3 text-right">Tourn</th>
                  <th className="px-3 py-3 text-right">M</th>
                  <th className="px-3 py-3 text-right">Runs</th>
                  <th className="px-3 py-3 text-right">Avg</th>
                  <th className="px-3 py-3 text-right">SR</th>
                  <th className="px-3 py-3 text-right">Wkts</th>
                  <th className="px-3 py-3 text-right">Econ</th>
                  <th className="px-4 py-3 text-right">Dismissals</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {bundle.careerStats.map((s) => (
                  <tr key={s.playerId}>
                    <td className="px-4 py-2.5 font-semibold text-[#0a1628]">
                      <Link href={`/players/${s.playerId}`} className="hover:underline">{s.fullName}</Link>
                    </td>
                    <td className="tabular-nums px-3 py-2.5 text-right">{s.tournamentsPlayed ?? 1}</td>
                    <td className="tabular-nums px-3 py-2.5 text-right">{s.matchesPlayed}</td>
                    <td className="tabular-nums px-3 py-2.5 text-right font-bold">{s.runsScored}</td>
                    <td className="tabular-nums px-3 py-2.5 text-right">{s.battingAverage.toFixed(2)}</td>
                    <td className="tabular-nums px-3 py-2.5 text-right">{s.battingStrikeRate.toFixed(2)}</td>
                    <td className="tabular-nums px-3 py-2.5 text-right font-bold text-emerald-700">{s.wickets}</td>
                    <td className="tabular-nums px-3 py-2.5 text-right">{s.bowlingEconomy.toFixed(2)}</td>
                    <td className="tabular-nums px-4 py-2.5 text-right">{s.catches + s.runOuts + s.stumpings}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      ) : null}

      {/* Match History */}
      {tab === "history" ? (
        <Card>
          <CardHeader><CardTitle>Completed Match History</CardTitle></CardHeader>
          <CardContent className="divide-y divide-slate-100">
            {bundle.matchHistory.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">No completed matches yet.</p>
            ) : (
              bundle.matchHistory.map((m) => (
                <div key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-xs">
                  <div>
                    <Link href={`/matches/${m.id}`} className="font-semibold text-[#0a1628] hover:underline">
                      Match #{m.matchNumber}: {m.title ?? "Fixture"}
                    </Link>
                    <p className="text-slate-500">
                      {m.venue ?? "Venue TBD"} · {formatDate(m.completedAt)}
                    </p>
                    {m.resultSummary ? <p className="font-medium text-emerald-700">{m.resultSummary}</p> : null}
                  </div>
                  <div className="flex items-center gap-2">
                    {m.isVerified ? (
                      <Badge variant="success">
                        <CheckCircle2 className="h-3 w-3" /> Verified
                      </Badge>
                    ) : (
                      <Badge variant="neutral">{m.status}</Badge>
                    )}
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
