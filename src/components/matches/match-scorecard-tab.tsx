"use client";

import * as React from "react";
import { ClipboardList, History } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import type { MatchFullScorecard } from "@/domain/repositories/scoring.repository";
import { formatOvers } from "@/lib/cricket/rules";
import { formatDateTime } from "@/lib/utils";

interface MatchScorecardTabProps {
  data: MatchFullScorecard;
}

export function MatchScorecardTab({ data }: MatchScorecardTabProps) {
  const { match, innings, events } = data;
  const [selectedInningsId, setSelectedInningsId] = React.useState<string>(
    innings.find((i) => i.status === "in_progress")?.id ??
      innings[innings.length - 1]?.id ??
      ""
  );

  React.useEffect(() => {
    if (innings.length > 0 && !innings.some((i) => i.id === selectedInningsId)) {
      const next = innings.find((i) => i.status === "in_progress") ?? innings[0];
      if (next) setSelectedInningsId(next.id);
    }
  }, [innings, selectedInningsId]);

  const active = innings.find((i) => i.id === selectedInningsId) ?? innings[0];
  if (!active) {
    return (
      <EmptyState
        icon={ClipboardList}
        title="Scorecard not available yet"
        description="Record the toss and start scoring to generate live batting, bowling, extras, and fall-of-wickets scorecards automatically."
      />
    );
  }

  return (
    <div className="space-y-4">
      {/* Innings Selector Pills */}
      {innings.length > 1 ? (
        <div className="flex gap-2 overflow-x-auto no-scrollbar pb-0.5">
          {innings.map((inn) => {
            const isSelected = inn.id === active.id;
            return (
              <button
                key={inn.id}
                type="button"
                onClick={() => setSelectedInningsId(inn.id)}
                className={`flex min-h-[44px] shrink-0 items-center gap-2 rounded-xl px-4 text-xs font-bold transition-colors ${
                  isSelected
                    ? "bg-[#0a1628] text-white shadow-sm"
                    : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                <span>
                  {inn.battingTeamCode} ({inn.inningsType === "super_over" ? "SO" : `Inn ${inn.inningsNumber}`})
                </span>
                <span className={`tabular-nums ${isSelected ? "text-emerald-300" : "text-slate-500"}`}>
                  {inn.totalRuns}/{inn.totalWickets}
                </span>
              </button>
            );
          })}
        </div>
      ) : null}

      {/* Selected Innings Card */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3.5 sm:px-5">
          <div className="min-w-0">
            <h3 className="truncate text-sm font-bold text-slate-900 sm:text-base">
              {active.battingTeamName}
            </h3>
            <p className="text-[11px] text-slate-500">
              Innings #{active.inningsNumber}
              {active.targetRuns ? ` · Target ${active.targetRuns}` : ""}
            </p>
          </div>
          <div className="shrink-0 text-right">
            <p className="tabular-nums text-xl font-extrabold text-[#0a1628]">
              {active.totalRuns}/{active.totalWickets}
            </p>
            <p className="tabular-nums text-[11px] font-medium text-slate-500">
              {formatOvers(active.totalLegalBalls, match.ballsPerOver)} / {active.maxOvers} ov
            </p>
          </div>
        </div>

        {/* Batting Section */}
        <div className="p-4 sm:p-5">
          <h4 className="mb-2.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Batting
          </h4>

          {active.battingRows.length === 0 ? (
            <p className="rounded-xl bg-slate-50 px-3 py-4 text-center text-xs text-slate-500">
              No batting entries yet.
            </p>
          ) : (
            <>
              {/* Mobile Compact Player Rows */}
              <div className="divide-y divide-slate-100 sm:hidden">
                <div className="grid grid-cols-[1fr_repeat(4,2.4rem)] items-center pb-1.5 text-[10px] font-bold uppercase text-slate-400">
                  <span>Batter</span>
                  <span className="text-right">R</span>
                  <span className="text-right">B</span>
                  <span className="text-right">4s/6s</span>
                  <span className="text-right">SR</span>
                </div>
                {active.battingRows.map((b) => (
                  <div
                    key={b.playerId}
                    className="grid grid-cols-[1fr_repeat(4,2.4rem)] items-center gap-x-1 py-2.5"
                  >
                    <div className="min-w-0 pr-1">
                      <p className="truncate text-xs font-bold text-slate-900">
                        {b.fullName}
                        {!b.isOut ? (
                          <span className="ml-1 text-emerald-600">*</span>
                        ) : null}
                      </p>
                      <p className="truncate text-[10px] text-slate-500">{b.dismissalText}</p>
                    </div>
                    <span className="tabular-nums text-right text-sm font-extrabold text-slate-900">
                      {b.runs}
                    </span>
                    <span className="tabular-nums text-right text-xs text-slate-600">
                      {b.ballsFaced}
                    </span>
                    <span className="tabular-nums text-right text-[11px] text-slate-600">
                      {b.fours}/{b.sixes}
                    </span>
                    <span className="tabular-nums text-right text-[11px] text-slate-600">
                      {b.strikeRate.toFixed(0)}
                    </span>
                  </div>
                ))}
              </div>

              {/* Desktop / Tablet Table */}
              <div className="hidden overflow-x-auto sm:block">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 uppercase text-slate-500">
                    <tr>
                      <th className="py-2 pr-4">Batter</th>
                      <th className="py-2 pr-4">Dismissal</th>
                      <th className="py-2 text-right">R</th>
                      <th className="py-2 text-right">B</th>
                      <th className="py-2 text-right">4s</th>
                      <th className="py-2 text-right">6s</th>
                      <th className="py-2 text-right">SR</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {active.battingRows.map((b) => (
                      <tr key={b.playerId}>
                        <td className="py-2.5 pr-4 font-semibold text-slate-900">
                          {b.fullName}
                          {!b.isOut ? <span className="ml-1 text-emerald-600">*</span> : null}
                        </td>
                        <td className="py-2.5 pr-4 text-slate-500">{b.dismissalText}</td>
                        <td className="tabular-nums py-2.5 text-right font-bold text-slate-900">{b.runs}</td>
                        <td className="tabular-nums py-2.5 text-right text-slate-700">{b.ballsFaced}</td>
                        <td className="tabular-nums py-2.5 text-right text-slate-700">{b.fours}</td>
                        <td className="tabular-nums py-2.5 text-right text-slate-700">{b.sixes}</td>
                        <td className="tabular-nums py-2.5 text-right text-slate-700">{b.strikeRate.toFixed(1)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {/* Extras & Total Summary Strip */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs">
            <span className="font-medium text-slate-600">
              Extras: <strong className="tabular-nums text-slate-900">{active.extrasTotal}</strong>
              {active.penaltyRuns > 0 ? (
                <span className="ml-2">
                  · Penalty:{" "}
                  <strong className="tabular-nums text-slate-900">{active.penaltyRuns}</strong>
                </span>
              ) : null}
            </span>
            <span className="tabular-nums font-bold text-slate-900">
              Total: {active.totalRuns}/{active.totalWickets} (
              {formatOvers(active.totalLegalBalls, match.ballsPerOver)} ov)
            </span>
          </div>
        </div>

        {/* Bowling Section */}
        <div className="border-t border-slate-100 p-4 sm:p-5">
          <h4 className="mb-2.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Bowling
          </h4>

          {active.bowlingRows.length === 0 ? (
            <p className="rounded-xl bg-slate-50 px-3 py-4 text-center text-xs text-slate-500">
              No bowling figures yet.
            </p>
          ) : (
            <>
              {/* Mobile Compact Rows */}
              <div className="divide-y divide-slate-100 sm:hidden">
                <div className="grid grid-cols-[1fr_repeat(4,2.45rem)] items-center pb-1.5 text-[10px] font-bold uppercase text-slate-400">
                  <span>Bowler</span>
                  <span className="text-right">O</span>
                  <span className="text-right">M</span>
                  <span className="text-right">R-W</span>
                  <span className="text-right">Econ</span>
                </div>
                {active.bowlingRows.map((bw) => (
                  <div
                    key={bw.playerId}
                    className="grid grid-cols-[1fr_repeat(4,2.45rem)] items-center gap-x-1 py-2.5"
                  >
                    <div className="min-w-0 pr-1">
                      <p className="truncate text-xs font-bold text-slate-900">{bw.fullName}</p>
                      {bw.wides > 0 || bw.noBalls > 0 ? (
                        <p className="text-[10px] text-slate-500">
                          {bw.wides > 0 ? `Wd ${bw.wides}` : ""}
                          {bw.wides > 0 && bw.noBalls > 0 ? " · " : ""}
                          {bw.noBalls > 0 ? `Nb ${bw.noBalls}` : ""}
                        </p>
                      ) : null}
                    </div>
                    <span className="tabular-nums text-right text-xs text-slate-700">
                      {bw.oversDisplay}
                    </span>
                    <span className="tabular-nums text-right text-xs text-slate-600">
                      {bw.maidens}
                    </span>
                    <span className="tabular-nums text-right text-xs font-extrabold text-emerald-700">
                      {bw.runsConceded}-{bw.wickets}
                    </span>
                    <span className="tabular-nums text-right text-[11px] text-slate-600">
                      {bw.economy.toFixed(1)}
                    </span>
                  </div>
                ))}
              </div>

              {/* Desktop / Tablet Table */}
              <div className="hidden overflow-x-auto sm:block">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 uppercase text-slate-500">
                    <tr>
                      <th className="py-2 pr-4">Bowler</th>
                      <th className="py-2 text-right">O</th>
                      <th className="py-2 text-right">M</th>
                      <th className="py-2 text-right">R</th>
                      <th className="py-2 text-right">W</th>
                      <th className="py-2 text-right">Wd</th>
                      <th className="py-2 text-right">Nb</th>
                      <th className="py-2 text-right">Econ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {active.bowlingRows.map((bw) => (
                      <tr key={bw.playerId}>
                        <td className="py-2.5 pr-4 font-semibold text-slate-900">{bw.fullName}</td>
                        <td className="tabular-nums py-2.5 text-right">{bw.oversDisplay}</td>
                        <td className="tabular-nums py-2.5 text-right">{bw.maidens}</td>
                        <td className="tabular-nums py-2.5 text-right">{bw.runsConceded}</td>
                        <td className="tabular-nums py-2.5 text-right font-bold text-emerald-700">{bw.wickets}</td>
                        <td className="tabular-nums py-2.5 text-right">{bw.wides}</td>
                        <td className="tabular-nums py-2.5 text-right">{bw.noBalls}</td>
                        <td className="tabular-nums py-2.5 text-right">{bw.economy.toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>

        {/* Fall of Wickets & Partnerships */}
        <div className="grid grid-cols-1 gap-3 border-t border-slate-100 bg-slate-50/60 p-4 sm:grid-cols-2 sm:p-5">
          <div className="rounded-xl bg-white p-3.5 ring-1 ring-slate-200/80">
            <h4 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Fall of Wickets
            </h4>
            {active.fallOfWickets.length === 0 ? (
              <p className="text-xs text-slate-400">No wickets fallen.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {active.fallOfWickets.map((f) => (
                  <span
                    key={`${f.wicketNumber}-${f.runsAtFall}`}
                    className="rounded-lg bg-rose-50 px-2 py-1 text-[11px] font-medium text-rose-900 ring-1 ring-rose-200"
                  >
                    <strong className="tabular-nums">
                      {f.wicketNumber}-{f.runsAtFall}
                    </strong>{" "}
                    {f.dismissedName} ({f.oversDisplay})
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl bg-white p-3.5 ring-1 ring-slate-200/80">
            <h4 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Partnerships
            </h4>
            {active.partnerships.length === 0 ? (
              <p className="text-xs text-slate-400">No partnerships recorded.</p>
            ) : (
              <ul className="space-y-1.5 text-xs text-slate-700">
                {active.partnerships.map((p, idx) => (
                  <li key={`${p.wicketLabel}-${idx}`} className="flex items-center justify-between gap-2">
                    <span className="truncate">
                      <strong className="text-slate-900">{p.wicketLabel}:</strong> {p.batter1Name} &amp;{" "}
                      {p.batter2Name}
                    </span>
                    <span className="tabular-nums shrink-0 font-bold text-slate-900">
                      {p.runs} ({p.balls})
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>

      {/* Match Audit Events */}
      {events.length > 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <h4 className="mb-3 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
            <History className="h-3.5 w-3.5" />
            Event &amp; Correction Log
          </h4>
          <div className="space-y-2 text-xs">
            {events.slice(0, 15).map((ev) => (
              <div
                key={ev.id}
                className="flex flex-col gap-0.5 border-l-2 border-emerald-500 py-1 pl-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <span className="font-medium text-slate-800">{ev.summary}</span>
                <span className="shrink-0 text-[10px] text-slate-400">
                  {formatDateTime(ev.createdAt)}
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
