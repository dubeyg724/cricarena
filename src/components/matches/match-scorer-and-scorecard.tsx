"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Flag,
  Loader2,
  RotateCcw,
  ShieldAlert,
  Trophy,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { MatchFullScorecard } from "@/domain/repositories/scoring.repository";
import type { DismissalType, ExtraType } from "@/domain/types/database";
import {
  completeMatchAction,
  endInningsAction,
  recordDeliveryV2Action,
  recordPenaltyRunsAction,
  recordTossAction,
  setCreaseAction,
  undoLastDeliveryAction,
} from "@/app/actions/phase5.actions";
import { calculateRunRate, DISMISSAL_LABELS, formatOvers } from "@/lib/cricket/rules";
import { formatDateTime } from "@/lib/utils";

interface MatchScorerAndScorecardProps {
  data: MatchFullScorecard;
  canScore: boolean;
}

const DISMISSAL_OPTIONS = Object.keys(DISMISSAL_LABELS) as DismissalType[];

export function MatchScorerAndScorecard({ data, canScore }: MatchScorerAndScorecardProps) {
  const router = useRouter();
  const { match, innings, homeSquad, awaySquad, events } = data;

  const activeInn =
    innings.find((i) => i.status === "in_progress") ??
    innings.find((i) => i.status === "not_started") ??
    innings[innings.length - 1] ??
    null;

  const battingSquad = activeInn
    ? activeInn.battingTeamId === match.homeTeamId
      ? homeSquad
      : awaySquad
    : homeSquad;
  const bowlingSquad = activeInn
    ? activeInn.bowlingTeamId === match.homeTeamId
      ? homeSquad
      : awaySquad
    : awaySquad;

  const [tab, setTab] = React.useState<"scorer" | "scorecard">("scorer");
  const [busy, setBusy] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<{ type: "ok" | "err"; msg: string } | null>(null);

  // Toss draft
  const [tossWinner, setTossWinner] = React.useState(match.homeTeamId);
  const [tossDecision, setTossDecision] = React.useState<"bat" | "bowl">("bat");

  // Crease players
  const [strikerId, setStrikerId] = React.useState(
    activeInn?.currentStrikerId ?? battingSquad[0]?.playerId ?? ""
  );
  const [nonStrikerId, setNonStrikerId] = React.useState(
    activeInn?.currentNonStrikerId ?? battingSquad[1]?.playerId ?? ""
  );
  const [bowlerId, setBowlerId] = React.useState(
    activeInn?.currentBowlerId ?? bowlingSquad[0]?.playerId ?? ""
  );

  // Multi-extra toggles
  const [wide, setWide] = React.useState(false);
  const [noBall, setNoBall] = React.useState(false);
  const [byeRuns, setByeRuns] = React.useState(0);
  const [legByeRuns, setLegByeRuns] = React.useState(0);
  const [isFreeHit, setIsFreeHit] = React.useState(false);

  // Wicket drawer
  const [isWicket, setIsWicket] = React.useState(false);
  const [dismissalType, setDismissalType] = React.useState<DismissalType>("caught");
  const [dismissedPlayerId, setDismissedPlayerId] = React.useState("");
  const [fielderId, setFielderId] = React.useState("");

  // Penalty & complete match
  const [penaltyRuns, setPenaltyRuns] = React.useState(5);
  const [penaltyReason, setPenaltyReason] = React.useState("");

  const run = async (
    key: string,
    fn: () => Promise<{ success: boolean; error?: string }>,
    okMsg: string
  ) => {
    setFeedback(null);
    setBusy(key);
    const res = await fn();
    setBusy(null);
    if (!res.success) {
      setFeedback({ type: "err", msg: res.error ?? "Operation failed." });
      return;
    }
    setFeedback({ type: "ok", msg: okMsg });
    router.refresh();
  };

  const handleScoreBall = (runsOffBat: number) => {
    if (!activeInn) return;
    const extras: Array<{ type: ExtraType; runs: number }> = [];
    if (wide) extras.push({ type: "wide", runs: 1 });
    if (noBall) extras.push({ type: "no_ball", runs: 1 });
    if (byeRuns > 0) extras.push({ type: "bye", runs: byeRuns });
    if (legByeRuns > 0) extras.push({ type: "leg_bye", runs: legByeRuns });

    run(
      `ball-${runsOffBat}`,
      () =>
        recordDeliveryV2Action({
          matchId: match.id,
          matchInningsId: activeInn.id,
          bowlerId: activeInn.currentBowlerId ?? bowlerId,
          strikerId: activeInn.currentStrikerId ?? strikerId,
          nonStrikerId: activeInn.currentNonStrikerId ?? nonStrikerId,
          runsOffBat,
          extras,
          dismissalType: isWicket ? dismissalType : null,
          dismissedPlayerId: isWicket
            ? dismissedPlayerId || activeInn.currentStrikerId || strikerId
            : null,
          fielderId: isWicket && fielderId ? fielderId : null,
          isFreeHit,
        }),
      "Delivery recorded & stats recalculated!"
    ).then(() => {
      setWide(false);
      setNoBall(false);
      setByeRuns(0);
      setLegByeRuns(0);
      setIsWicket(false);
      setIsFreeHit(noBall);
    });
  };

  const rrrText =
    activeInn?.targetRuns != null
      ? (() => {
          const remRuns = Math.max(0, activeInn.targetRuns - activeInn.totalRuns);
          const remBalls = Math.max(0, activeInn.maxOvers * match.ballsPerOver - activeInn.totalLegalBalls);
          return remBalls > 0 ? ((remRuns * match.ballsPerOver) / remBalls).toFixed(2) : "—";
        })()
      : null;

  return (
    <div className="space-y-6">
      {/* Live Scoreboard Header */}
      <Card className="overflow-hidden bg-[#0a1628] text-white">
        <CardContent className="flex flex-col gap-4 p-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge className="bg-emerald-500/20 text-emerald-300 ring-emerald-400/40 uppercase">
                {match.status.replaceAll("_", " ")}
              </Badge>
              <span className="text-xs text-slate-300">
                Match #{match.matchNumber} · {match.venue ?? "Venue TBD"}
              </span>
            </div>
            <h2 className="mt-2 text-2xl font-bold tracking-tight">
              {match.homeTeamName} vs {match.awayTeamName}
            </h2>
            {match.resultSummary ? (
              <p className="mt-1 text-sm font-semibold text-emerald-400">{match.resultSummary}</p>
            ) : activeInn ? (
              <p className="mt-1 text-sm text-slate-200">
                <strong>{activeInn.battingTeamCode}:</strong>{" "}
                <span className="tabular-nums text-xl font-extrabold text-emerald-300">
                  {activeInn.totalRuns}/{activeInn.totalWickets}
                </span>{" "}
                <span className="tabular-nums text-xs text-slate-300">
                  ({formatOvers(activeInn.totalLegalBalls, match.ballsPerOver)} / {activeInn.maxOvers} ov) ·
                  CRR {calculateRunRate(activeInn.totalRuns, activeInn.totalLegalBalls, match.ballsPerOver)}
                  {activeInn.targetRuns ? ` · Target ${activeInn.targetRuns} (RRR ${rrrText})` : ""}
                </span>
              </p>
            ) : null}
          </div>

          <div className="inline-flex rounded-lg bg-white/10 p-1">
            <button
              type="button"
              onClick={() => setTab("scorer")}
              className={`rounded-md px-3.5 py-1.5 text-xs font-semibold ${
                tab === "scorer" ? "bg-emerald-500 text-[#060e1a]" : "text-slate-200"
              }`}
            >
              Live Scorer
            </button>
            <button
              type="button"
              onClick={() => setTab("scorecard")}
              className={`rounded-md px-3.5 py-1.5 text-xs font-semibold ${
                tab === "scorecard" ? "bg-emerald-500 text-[#060e1a]" : "text-slate-200"
              }`}
            >
              Scorecard
            </button>
          </div>
        </CardContent>
      </Card>

      {feedback ? (
        <div
          className={`flex items-start gap-2 rounded-lg border p-3 text-xs font-medium ${
            feedback.type === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : "border-rose-200 bg-rose-50 text-rose-800"
          }`}
        >
          {feedback.type === "ok" ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
          ) : (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          )}
          <span>{feedback.msg}</span>
        </div>
      ) : null}

      {tab === "scorer" ? (
        <div className="space-y-5">
          {/* Toss Recording */}
          {canScore && !match.tossWinnerTeamId ? (
            <Card className="border-emerald-200">
              <CardHeader>
                <CardTitle>Record Toss</CardTitle>
                <CardDescription>Initializes Innings 1 and Innings 2 automatically</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-wrap items-center gap-3">
                <select
                  value={tossWinner}
                  onChange={(e) => setTossWinner(e.target.value)}
                  className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs"
                >
                  <option value={match.homeTeamId}>{match.homeTeamName}</option>
                  <option value={match.awayTeamId}>{match.awayTeamName}</option>
                </select>
                <select
                  value={tossDecision}
                  onChange={(e) => setTossDecision(e.target.value as "bat" | "bowl")}
                  className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs"
                >
                  <option value="bat">Elected to Bat</option>
                  <option value="bowl">Elected to Bowl</option>
                </select>
                <Button
                  size="sm"
                  disabled={busy === "toss"}
                  onClick={() =>
                    run(
                      "toss",
                      () => recordTossAction({ matchId: match.id, tossWinnerTeamId: tossWinner, tossDecision }),
                      "Toss recorded and innings created!"
                    )
                  }
                >
                  Save Toss
                </Button>
              </CardContent>
            </Card>
          ) : null}

          {/* Tablet-Friendly Scoring Pad */}
          {canScore && activeInn && activeInn.status !== "completed" ? (
            <Card>
              <CardHeader>
                <CardTitle>Ball-by-Ball Scorer Pad — Innings #{activeInn.inningsNumber} ({activeInn.battingTeamCode})</CardTitle>
                <CardDescription>
                  Ball counts are strictly computed from legal deliveries — wides &amp; no-balls never increment over count.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                {/* Crease Selectors */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                  <select value={strikerId} onChange={(e) => setStrikerId(e.target.value)} className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-xs">
                    <option value="">Striker...</option>
                    {battingSquad.map((p) => <option key={p.playerId} value={p.playerId}>* {p.fullName}</option>)}
                  </select>
                  <select value={nonStrikerId} onChange={(e) => setNonStrikerId(e.target.value)} className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-xs">
                    <option value="">Non-striker...</option>
                    {battingSquad.map((p) => <option key={p.playerId} value={p.playerId}>{p.fullName}</option>)}
                  </select>
                  <select value={bowlerId} onChange={(e) => setBowlerId(e.target.value)} className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-xs">
                    <option value="">Bowler...</option>
                    {bowlingSquad.map((p) => <option key={p.playerId} value={p.playerId}>{p.fullName}</option>)}
                  </select>
                  <Button
                    size="sm"
                    variant="navy"
                    onClick={() =>
                      run(
                        "crease",
                        () => setCreaseAction({ matchId: match.id, matchInningsId: activeInn.id, strikerId, nonStrikerId, bowlerId }),
                        "Crease players updated."
                      )
                    }
                  >
                    Set Crease
                  </Button>
                </div>

                {/* Multi-Extras Toggles */}
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" onClick={() => { setWide((v) => !v); if (!wide) setNoBall(false); }} className={`rounded-lg px-3.5 py-2 text-xs font-bold ring-1 ${wide ? "bg-amber-500 text-white ring-amber-600" : "bg-white text-slate-700 ring-slate-300"}`}>
                    Wide
                  </button>
                  <button type="button" onClick={() => { setNoBall((v) => !v); if (!noBall) setWide(false); }} className={`rounded-lg px-3.5 py-2 text-xs font-bold ring-1 ${noBall ? "bg-amber-600 text-white ring-amber-700" : "bg-white text-slate-700 ring-slate-300"}`}>
                    No-Ball
                  </button>
                  <select value={byeRuns} onChange={(e) => setByeRuns(Number(e.target.value))} className="h-9 rounded-lg border border-slate-300 bg-white px-2 text-xs">
                    {[0, 1, 2, 3, 4].map((n) => <option key={n} value={n}>Byes: {n}</option>)}
                  </select>
                  <select value={legByeRuns} onChange={(e) => setLegByeRuns(Number(e.target.value))} className="h-9 rounded-lg border border-slate-300 bg-white px-2 text-xs">
                    {[0, 1, 2, 3, 4].map((n) => <option key={n} value={n}>Leg Byes: {n}</option>)}
                  </select>
                  <button type="button" onClick={() => setIsWicket((v) => !v)} className={`rounded-lg px-3.5 py-2 text-xs font-bold ring-1 ${isWicket ? "bg-rose-600 text-white ring-rose-700" : "bg-white text-rose-700 ring-rose-300"}`}>
                    {isWicket ? "WICKET ON" : "+ Wicket"}
                  </button>
                  <label className="ml-2 inline-flex items-center gap-1.5 text-xs font-medium text-slate-700">
                    <input type="checkbox" checked={isFreeHit} onChange={(e) => setIsFreeHit(e.target.checked)} />
                    Free Hit
                  </label>
                </div>

                {/* Wicket Details */}
                {isWicket ? (
                  <div className="grid grid-cols-1 gap-3 rounded-xl border border-rose-200 bg-rose-50/70 p-3 sm:grid-cols-3">
                    <select value={dismissalType} onChange={(e) => setDismissalType(e.target.value as DismissalType)} className="h-9 rounded border border-rose-300 bg-white px-2 text-xs">
                      {DISMISSAL_OPTIONS.map((dt) => (
                        <option key={dt} value={dt}>{DISMISSAL_LABELS[dt]}</option>
                      ))}
                    </select>
                    <select value={dismissedPlayerId} onChange={(e) => setDismissedPlayerId(e.target.value)} className="h-9 rounded border border-rose-300 bg-white px-2 text-xs">
                      <option value="">Dismissed batter (default striker)</option>
                      {battingSquad.map((p) => <option key={p.playerId} value={p.playerId}>{p.fullName}</option>)}
                    </select>
                    <select value={fielderId} onChange={(e) => setFielderId(e.target.value)} className="h-9 rounded border border-rose-300 bg-white px-2 text-xs">
                      <option value="">Fielder (optional)</option>
                      {bowlingSquad.map((p) => <option key={p.playerId} value={p.playerId}>{p.fullName}</option>)}
                    </select>
                  </div>
                ) : null}

                {/* Large Run Pad (Tablet Optimized) */}
                <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
                  {[0, 1, 2, 3, 4, 6].map((runs) => (
                    <button
                      key={runs}
                      type="button"
                      disabled={busy !== null}
                      onClick={() => handleScoreBall(runs)}
                      className={`flex h-16 items-center justify-center rounded-xl text-2xl font-extrabold shadow-sm transition-transform active:scale-95 disabled:opacity-50 ${
                        runs === 4
                          ? "bg-emerald-600 text-white hover:bg-emerald-700"
                          : runs === 6
                            ? "bg-[#0a1628] text-emerald-300 hover:bg-[#11223d]"
                            : "bg-slate-100 text-slate-900 hover:bg-slate-200"
                      }`}
                    >
                      {busy === `ball-${runs}` ? <Loader2 className="h-5 w-5 animate-spin" /> : runs}
                    </button>
                  ))}
                </div>

                {/* Controls: Undo, Penalty, End Innings */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        run(
                          "undo",
                          () => undoLastDeliveryAction({ matchId: match.id, matchInningsId: activeInn.id }),
                          "Last delivery undone & stats recalculated."
                        )
                      }
                    >
                      <RotateCcw className="h-3.5 w-3.5" /> Undo Last Ball
                    </Button>
                    <input type="number" min={1} max={25} value={penaltyRuns} onChange={(e) => setPenaltyRuns(Number(e.target.value))} className="h-8 w-16 rounded border border-slate-300 px-2 text-xs" />
                    <input value={penaltyReason} onChange={(e) => setPenaltyReason(e.target.value)} placeholder="Penalty reason" className="h-8 w-36 rounded border border-slate-300 px-2 text-xs" />
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        run(
                          "penalty",
                          () => recordPenaltyRunsAction({ matchId: match.id, matchInningsId: activeInn.id, runs: penaltyRuns, reason: penaltyReason || "Penalty awarded" }),
                          `Awarded +${penaltyRuns} penalty runs.`
                        )
                      }
                    >
                      <ShieldAlert className="h-3.5 w-3.5" /> +Penalty
                    </Button>
                  </div>

                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="navy"
                      onClick={() =>
                        run("end-inn", () => endInningsAction(match.id, activeInn.id), "Innings completed!")
                      }
                    >
                      <Flag className="h-3.5 w-3.5" /> End Innings
                    </Button>
                    <Button
                      size="sm"
                      onClick={() =>
                        run(
                          "complete",
                          () =>
                            completeMatchAction({
                              matchId: match.id,
                              status: "completed",
                              winnerTeamId: match.homeTeamId,
                              resultSummary: `${match.homeTeamName} completed match`,
                            }),
                          "Match completed & points table updated!"
                        )
                      }
                    >
                      <Trophy className="h-3.5 w-3.5" /> Finish Match
                    </Button>
                  </div>
                </div>

                {/* Recent Delivery Chips */}
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {activeInn.recentDeliveries.slice(0, 12).map((d) => (
                    <span
                      key={d.id}
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-mono text-[11px] font-semibold ${
                        d.isVoided
                          ? "bg-slate-100 text-slate-400 line-through"
                          : d.isWicket
                            ? "bg-rose-600 text-white"
                            : d.runsOffBat === 4 || d.runsOffBat === 6
                              ? "bg-emerald-600 text-white"
                              : "bg-slate-100 text-slate-800"
                      }`}
                    >
                      {d.overNumber}.{d.ballInOver}: {d.totalRuns}
                      {d.extrasSummary ? `(${d.extrasSummary})` : ""}
                      {d.isWicket ? " W" : ""}
                    </span>
                  ))}
                </div>
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : (
        /* AUTO-GENERATED SCORECARD TAB */
        <div className="space-y-6">
          {innings.map((inn) => (
            <Card key={inn.id}>
              <CardHeader className="bg-slate-50 border-b border-slate-200">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle className="text-base">
                      {inn.battingTeamName} — Innings #{inn.inningsNumber}
                    </CardTitle>
                    <CardDescription>
                      Extras: {inn.extrasTotal} · Penalty: {inn.penaltyRuns}
                      {inn.targetRuns ? ` · Target: ${inn.targetRuns}` : ""}
                    </CardDescription>
                  </div>
                  <span className="tabular-nums text-xl font-extrabold text-[#0a1628]">
                    {inn.totalRuns}/{inn.totalWickets}{" "}
                    <span className="text-xs font-medium text-slate-500">
                      ({formatOvers(inn.totalLegalBalls, match.ballsPerOver)} ov)
                    </span>
                  </span>
                </div>
              </CardHeader>
              <CardContent className="space-y-5 p-5">
                {/* Batting Table */}
                <div className="overflow-x-auto">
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
                      {inn.battingRows.map((b) => (
                        <tr key={b.playerId}>
                          <td className="py-2 pr-4 font-semibold text-slate-900">{b.fullName}</td>
                          <td className="py-2 pr-4 text-slate-500">{b.dismissalText}</td>
                          <td className="tabular-nums py-2 text-right font-bold">{b.runs}</td>
                          <td className="tabular-nums py-2 text-right">{b.ballsFaced}</td>
                          <td className="tabular-nums py-2 text-right">{b.fours}</td>
                          <td className="tabular-nums py-2 text-right">{b.sixes}</td>
                          <td className="tabular-nums py-2 text-right">{b.strikeRate.toFixed(1)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Bowling Table */}
                <div className="overflow-x-auto">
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
                      {inn.bowlingRows.map((bw) => (
                        <tr key={bw.playerId}>
                          <td className="py-2 pr-4 font-semibold text-slate-900">{bw.fullName}</td>
                          <td className="tabular-nums py-2 text-right">{bw.oversDisplay}</td>
                          <td className="tabular-nums py-2 text-right">{bw.maidens}</td>
                          <td className="tabular-nums py-2 text-right">{bw.runsConceded}</td>
                          <td className="tabular-nums py-2 text-right font-bold text-emerald-700">{bw.wickets}</td>
                          <td className="tabular-nums py-2 text-right">{bw.wides}</td>
                          <td className="tabular-nums py-2 text-right">{bw.noBalls}</td>
                          <td className="tabular-nums py-2 text-right">{bw.economy.toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Fall of Wickets & Partnerships */}
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="rounded-lg bg-slate-50 p-3 text-xs">
                    <p className="mb-1.5 font-bold uppercase text-slate-600">Fall of Wickets</p>
                    {inn.fallOfWickets.length === 0 ? (
                      <p className="text-slate-400">No wickets fell.</p>
                    ) : (
                      <p className="text-slate-700">
                        {inn.fallOfWickets
                          .map((f) => `${f.wicketNumber}-${f.runsAtFall} (${f.dismissedName}, ${f.oversDisplay} ov)`)
                          .join(" · ")}
                      </p>
                    )}
                  </div>
                  <div className="rounded-lg bg-slate-50 p-3 text-xs">
                    <p className="mb-1.5 font-bold uppercase text-slate-600">Partnerships</p>
                    {inn.partnerships.length === 0 ? (
                      <p className="text-slate-400">No partnerships yet.</p>
                    ) : (
                      <ul className="space-y-1 text-slate-700">
                        {inn.partnerships.map((p, idx) => (
                          <li key={idx}>
                            <strong>{p.wicketLabel}:</strong> {p.runs} ({p.balls}) — {p.batter1Name} &amp; {p.batter2Name}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}

          {/* Match Audit Events */}
          <Card>
            <CardHeader>
              <CardTitle>Match Event &amp; Correction History</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-xs">
              {events.map((ev) => (
                <div key={ev.id} className="flex items-center justify-between border-l-2 border-emerald-500 pl-3 py-1">
                  <span className="font-medium text-slate-800">{ev.summary}</span>
                  <span className="text-[10px] text-slate-400">{formatDateTime(ev.createdAt)}</span>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
