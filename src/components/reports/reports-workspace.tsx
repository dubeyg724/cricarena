"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Download, Printer } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { TournamentAnalyticsBundle } from "@/domain/repositories/analytics.repository";
import type { Tournament } from "@/domain/types/database";
import { formatINR, formatINRCompact } from "@/lib/currency/inr";
import { formatDate } from "@/lib/utils";

interface ReportsWorkspaceProps {
  tournaments: Tournament[];
  selectedTournamentId: string;
  bundle: TournamentAnalyticsBundle;
}

export function ReportsWorkspace({
  tournaments,
  selectedTournamentId,
  bundle,
}: ReportsWorkspaceProps) {
  const router = useRouter();

  const chartData = bundle.teamExpenditure.map((t) => ({
    team: t.shortCode,
    Spent: Math.round(t.spentPursePaise / 100),
    Remaining: Math.round(t.remainingPursePaise / 100),
  }));

  const exportLinks = [
    { type: "auction", label: "Auction Expenditure CSV" },
    { type: "points", label: "Points Table CSV" },
    { type: "batting", label: "Batting Stats CSV" },
    { type: "bowling", label: "Bowling Stats CSV" },
    { type: "fielding", label: "Fielding Stats CSV" },
    { type: "career", label: "Career Stats CSV" },
  ];

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        {tournaments.length > 0 ? (
          <select
            aria-label="Tournament"
            value={selectedTournamentId}
            onChange={(e) => router.push(`/reports?tournament=${e.target.value}`)}
            className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-900"
          >
            {tournaments.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.season_label})
              </option>
            ))}
          </select>
        ) : <span />}

        <Button size="sm" variant="navy" onClick={() => window.print()}>
          <Printer className="h-3.5 w-3.5" />
          Print / Save as PDF
        </Button>
      </div>

      {/* CSV Exports Grid */}
      {selectedTournamentId ? (
        <Card className="no-print">
          <CardHeader>
            <CardTitle>Download CSV Reports</CardTitle>
            <CardDescription>Formula-safe RFC-4180 CSV exports generated from PostgreSQL</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {exportLinks.map((ex) => (
              <a
                key={ex.type}
                href={`/api/exports/csv?type=${ex.type}&tournament=${selectedTournamentId}`}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 hover:bg-emerald-50 hover:text-emerald-800"
              >
                <Download className="h-3.5 w-3.5" />
                {ex.label}
              </a>
            ))}
          </CardContent>
        </Card>
      ) : null}

      {/* Team Auction Expenditure Summary */}
      <Card>
        <CardHeader>
          <CardTitle>Team Auction Expenditure Report</CardTitle>
          <CardDescription>Exact INR balances computed from integer-paise purse transactions</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {chartData.length > 0 ? (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                  <XAxis dataKey="team" tick={{ fontSize: 11, fill: "#475569" }} />
                  <YAxis tick={{ fontSize: 11, fill: "#475569" }} />
                  <Tooltip contentStyle={{ backgroundColor: "#0a1628", color: "#fff", borderRadius: 8 }} />
                  <Legend />
                  <Bar dataKey="Spent" fill="#0a1628" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="Remaining" fill="#10b981" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : null}

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Team</th>
                  <th className="px-3 py-3 text-right">Squad</th>
                  <th className="px-3 py-3 text-right">Initial Purse</th>
                  <th className="px-3 py-3 text-right">Spent</th>
                  <th className="px-3 py-3 text-right">Remaining</th>
                  <th className="px-4 py-3 text-right">Utilized</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {bundle.teamExpenditure.map((t) => (
                  <tr key={t.tournamentTeamId}>
                    <td className="px-4 py-2.5 font-semibold text-slate-900">
                      {t.teamName} ({t.shortCode})
                    </td>
                    <td className="tabular-nums px-3 py-2.5 text-right">{t.squadCount}</td>
                    <td className="tabular-nums px-3 py-2.5 text-right">{formatINR(t.initialPursePaise)}</td>
                    <td className="tabular-nums px-3 py-2.5 text-right font-semibold text-rose-700">{formatINR(t.spentPursePaise)}</td>
                    <td className="tabular-nums px-3 py-2.5 text-right font-bold text-emerald-700">{formatINR(t.remainingPursePaise)}</td>
                    <td className="tabular-nums px-4 py-2.5 text-right">{t.utilizationPct}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Player Purchases Report */}
      <Card>
        <CardHeader>
          <CardTitle>Winning Auction Purchases ({bundle.auctionPurchases.length})</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          {bundle.auctionPurchases.length === 0 ? (
            <p className="p-8 text-center text-xs text-slate-500">No auction purchases committed yet.</p>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Player</th>
                  <th className="px-4 py-3">Winning Team</th>
                  <th className="px-4 py-3 text-right">Final Price</th>
                  <th className="px-4 py-3">Outcome</th>
                  <th className="px-4 py-3">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {bundle.auctionPurchases.map((p) => (
                  <tr key={p.id}>
                    <td className="px-4 py-2.5 font-semibold text-slate-900">
                      {p.playerName} <span className="font-mono text-[11px] font-normal text-slate-500">({p.playerCode})</span>
                    </td>
                    <td className="px-4 py-2.5">{p.teamName} ({p.teamCode})</td>
                    <td className="tabular-nums px-4 py-2.5 text-right font-bold text-emerald-700">
                      {formatINRCompact(p.finalPricePaise)}
                    </td>
                    <td className="px-4 py-2.5 capitalize">{p.outcome.replaceAll("_", " ")}</td>
                    <td className="px-4 py-2.5 text-slate-500">{formatDate(p.resolvedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
