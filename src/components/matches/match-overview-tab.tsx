"use client";

import * as React from "react";
import {
  Award,
  CalendarDays,
  ChevronRight,
  ClipboardList,
  Coins,
  MapPin,
  MessageSquareText,
  Radio,
  ShieldCheck,
  Trophy,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { TeamAvatar } from "@/components/matches/team-avatar";
import type { InningsScorecardDTO, MatchFullScorecard } from "@/domain/repositories/scoring.repository";
import { calculateRunRate, formatOvers } from "@/lib/cricket/rules";
import { formatDateTime } from "@/lib/utils";

interface MatchOverviewTabProps {
  data: MatchFullScorecard;
  activeInn: InningsScorecardDTO | null;
  canScore: boolean;
  onNavigateTab: (tab: "overview" | "scoring" | "scorecard" | "commentary") => void;
}

function computePlayerOfMatch(data: MatchFullScorecard) {
  const scores = new Map<string, { name: string; points: number; summary: string[] }>();

  for (const inn of data.innings) {
    for (const b of inn.battingRows) {
      if (b.runs === 0 && b.ballsFaced === 0) continue;
      const entry = scores.get(b.playerId) ?? { name: b.fullName, points: 0, summary: [] };
      entry.points += b.runs + b.fours + b.sixes * 2;
      entry.summary.push(`${b.runs} (${b.ballsFaced})`);
      scores.set(b.playerId, entry);
    }
    for (const bw of inn.bowlingRows) {
      if (bw.legalBalls === 0 && bw.wickets === 0) continue;
      const entry = scores.get(bw.playerId) ?? { name: bw.fullName, points: 0, summary: [] };
      entry.points += bw.wickets * 22 + bw.maidens * 6;
      entry.summary.push(`${bw.wickets}/${bw.runsConceded}`);
      scores.set(bw.playerId, entry);
    }
  }

  let best: { name: string; points: number; summary: string[] } | null = null;
  for (const item of scores.values()) {
    if (!best || item.points > best.points) best = item;
  }
  return best && best.points > 0 ? best : null;
}

export function MatchOverviewTab({
  data,
  activeInn,
  canScore,
  onNavigateTab,
}: MatchOverviewTabProps) {
  const { match, innings } = data;
  const isCompleted = ["completed", "tied", "no_result", "abandoned"].includes(match.status);
  const isLive = match.status === "live" || match.status === "super_over";

  const homeInnings = innings.find((i) => i.battingTeamId === match.homeTeamId) ?? null;
  const awayInnings = innings.find((i) => i.battingTeamId === match.awayTeamId) ?? null;

  const tossWinnerName =
    match.tossWinnerTeamId === match.homeTeamId
      ? match.homeTeamName
      : match.tossWinnerTeamId === match.awayTeamId
        ? match.awayTeamName
        : null;

  const rrrText =
    activeInn?.targetRuns != null
      ? (() => {
          const remRuns = Math.max(0, activeInn.targetRuns - activeInn.totalRuns);
          const remBalls = Math.max(
            0,
            activeInn.maxOvers * match.ballsPerOver - activeInn.totalLegalBalls
          );
          return remBalls > 0 ? ((remRuns * match.ballsPerOver) / remBalls).toFixed(2) : null;
        })()
      : null;

  const runsNeeded =
    activeInn?.targetRuns != null ? Math.max(0, activeInn.targetRuns - activeInn.totalRuns) : null;
  const ballsLeft =
    activeInn?.targetRuns != null
      ? Math.max(0, activeInn.maxOvers * match.ballsPerOver - activeInn.totalLegalBalls)
      : null;

  const potm = isCompleted ? computePlayerOfMatch(data) : null;

  return (
    <div className="space-y-4">
      {/* Prominent Scoreboard Hero Card */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="bg-[#0a1628] px-4 py-3 text-white sm:px-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate text-[11px] font-semibold uppercase tracking-wider text-emerald-300">
                {match.tournamentName}
              </p>
              <p className="mt-0.5 text-xs text-slate-300">
                Match #{match.matchNumber} · {match.stage.replaceAll("_", " ")} ·{" "}
                {match.oversPerInnings} ov
              </p>
            </div>
            <Badge
              variant={isLive ? "live" : isCompleted ? "success" : "navy"}
              className="shrink-0 uppercase"
            >
              {isLive ? (
                <span className="inline-flex items-center gap-1">
                  <Radio className="h-3 w-3" />
                  Live
                </span>
              ) : (
                match.status.replaceAll("_", " ")
              )}
            </Badge>
          </div>
        </div>

        <div className="space-y-4 p-4 sm:p-5">
          {/* Team Scores */}
          <div className="space-y-3">
            {[
              {
                id: match.homeTeamId,
                name: match.homeTeamName,
                code: match.homeTeamCode,
                logoUrl: match.homeTeamLogoUrl,
                color: match.homeTeamColor,
                inn: homeInnings,
              },
              {
                id: match.awayTeamId,
                name: match.awayTeamName,
                code: match.awayTeamCode,
                logoUrl: match.awayTeamLogoUrl,
                color: match.awayTeamColor,
                inn: awayInnings,
              },
            ].map((team) => {
              const isBattingNow = activeInn?.battingTeamId === team.id && isLive;
              const isWinner = match.winnerTeamId === team.id;
              return (
                <div
                  key={team.id}
                  className={`flex items-center justify-between gap-3 rounded-xl px-3 py-2.5 ${
                    isWinner
                      ? "bg-emerald-50 ring-1 ring-emerald-200"
                      : isBattingNow
                        ? "bg-slate-50 ring-1 ring-emerald-300/70"
                        : "bg-slate-50/70"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <TeamAvatar
                      name={team.name}
                      code={team.code}
                      logoUrl={team.logoUrl}
                      color={team.color}
                      size="md"
                    />
                    <div className="min-w-0">
                      <p className="flex items-center gap-1.5 truncate text-sm font-bold text-slate-900 sm:text-base">
                        <span className="truncate">{team.name}</span>
                        {isBattingNow ? (
                          <span className="inline-block h-2 w-2 shrink-0 rounded-full bg-emerald-500" />
                        ) : null}
                        {isWinner ? (
                          <Trophy className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                        ) : null}
                      </p>
                      <p className="text-[11px] font-medium uppercase text-slate-500">
                        {team.code}
                        {team.inn?.targetRuns ? ` · Target ${team.inn.targetRuns}` : ""}
                      </p>
                    </div>
                  </div>

                  <div className="shrink-0 text-right">
                    {team.inn && (team.inn.totalLegalBalls > 0 || team.inn.totalRuns > 0 || team.inn.status !== "not_started") ? (
                      <>
                        <p className="tabular-nums text-xl font-extrabold text-slate-900 sm:text-2xl">
                          {team.inn.totalRuns}/{team.inn.totalWickets}
                        </p>
                        <p className="tabular-nums text-[11px] font-medium text-slate-500">
                          ({formatOvers(team.inn.totalLegalBalls, match.ballsPerOver)} ov)
                        </p>
                      </>
                    ) : (
                      <p className="text-xs font-medium text-slate-400">Yet to bat</p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Match Status / Result / Chase Strip */}
          {match.resultSummary ? (
            <div className="flex items-center gap-2 rounded-xl bg-emerald-50 px-3.5 py-2.5 text-sm font-semibold text-emerald-800 ring-1 ring-emerald-200">
              <Trophy className="h-4 w-4 shrink-0 text-emerald-600" />
              <span>{match.resultSummary}</span>
            </div>
          ) : activeInn && runsNeeded !== null && ballsLeft !== null && activeInn.status !== "completed" ? (
            <div className="rounded-xl bg-amber-50 px-3.5 py-2.5 text-xs font-semibold text-amber-900 ring-1 ring-amber-200">
              {activeInn.battingTeamName} need{" "}
              <span className="tabular-nums font-extrabold">{runsNeeded}</span> run
              {runsNeeded === 1 ? "" : "s"} in{" "}
              <span className="tabular-nums font-extrabold">{ballsLeft}</span> ball
              {ballsLeft === 1 ? "" : "s"}
              {rrrText ? ` · RRR ${rrrText}` : ""}
            </div>
          ) : activeInn && isLive ? (
            <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-50 p-3 text-center">
              <div>
                <p className="text-[10px] font-semibold uppercase text-slate-500">Innings</p>
                <p className="mt-0.5 text-sm font-bold text-slate-900">#{activeInn.inningsNumber}</p>
              </div>
              <div>
                <p className="text-[10px] font-semibold uppercase text-slate-500">CRR</p>
                <p className="tabular-nums mt-0.5 text-sm font-bold text-emerald-700">
                  {calculateRunRate(
                    activeInn.totalRuns,
                    activeInn.totalLegalBalls,
                    match.ballsPerOver
                  )}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-semibold uppercase text-slate-500">Overs Left</p>
                <p className="tabular-nums mt-0.5 text-sm font-bold text-slate-900">
                  {formatOvers(
                    Math.max(0, activeInn.maxOvers * match.ballsPerOver - activeInn.totalLegalBalls),
                    match.ballsPerOver
                  )}
                </p>
              </div>
            </div>
          ) : null}

          {/* Toss Callout */}
          {tossWinnerName && match.tossDecision ? (
            <p className="flex items-center gap-2 text-xs text-slate-600">
              <Coins className="h-4 w-4 shrink-0 text-amber-500" />
              <span>
                <strong className="text-slate-900">{tossWinnerName}</strong> won the toss and
                elected to <strong>{match.tossDecision}</strong> first.
              </span>
            </p>
          ) : null}
        </div>
      </div>

      {/* Player of the Match Highlight (completed matches with real stats) */}
      {potm ? (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/70 px-4 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500 text-white shadow-sm">
              <Award className="h-5 w-5" />
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-amber-800">
                Top Performer (Match Impact)
              </p>
              <p className="text-sm font-bold text-slate-900">{potm.name}</p>
            </div>
          </div>
          <span className="tabular-nums rounded-lg bg-white px-2.5 py-1 text-xs font-bold text-amber-900 ring-1 ring-amber-200">
            {potm.summary.join(" & ")}
          </span>
        </div>
      ) : null}

      {/* Quick Action Navigation */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
        {canScore && !isCompleted ? (
          <Button
            size="lg"
            onClick={() => onNavigateTab("scoring")}
            className="h-12 w-full justify-between rounded-xl px-4 text-sm font-bold"
          >
            <span>{isLive ? "Continue Scoring" : "Start Scoring"}</span>
            <ChevronRight className="h-4 w-4" />
          </Button>
        ) : null}
        <Button
          size="lg"
          variant="outline"
          onClick={() => onNavigateTab("scorecard")}
          className="h-12 w-full justify-between rounded-xl px-4 text-sm font-semibold"
        >
          <span className="inline-flex items-center gap-2">
            <ClipboardList className="h-4 w-4 text-emerald-600" />
            View Scorecard
          </span>
          <ChevronRight className="h-4 w-4 text-slate-400" />
        </Button>
        <Button
          size="lg"
          variant="outline"
          onClick={() => onNavigateTab("commentary")}
          className="h-12 w-full justify-between rounded-xl px-4 text-sm font-semibold"
        >
          <span className="inline-flex items-center gap-2">
            <MessageSquareText className="h-4 w-4 text-emerald-600" />
            View Commentary
          </span>
          <ChevronRight className="h-4 w-4 text-slate-400" />
        </Button>
      </div>

      {/* Compact Match Info Card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-500">
          Match Details
        </h3>
        <dl className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
          <div className="flex items-start gap-2.5">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
            <div>
              <dt className="text-slate-500">Venue</dt>
              <dd className="font-semibold text-slate-900">
                {match.venue ? `${match.venue}${match.city ? `, ${match.city}` : ""}` : "Venue TBD"}
              </dd>
            </div>
          </div>
          <div className="flex items-start gap-2.5">
            <CalendarDays className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
            <div>
              <dt className="text-slate-500">Date &amp; Time</dt>
              <dd className="font-semibold text-slate-900">
                {match.scheduledAt ? formatDateTime(match.scheduledAt) : "Not scheduled"}
              </dd>
            </div>
          </div>
          {match.umpire1 || match.umpire2 || match.matchReferee ? (
            <div className="flex items-start gap-2.5 sm:col-span-2">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
              <div>
                <dt className="text-slate-500">Officials</dt>
                <dd className="font-semibold text-slate-900">
                  {[
                    match.umpire1 ? `U1: ${match.umpire1}` : null,
                    match.umpire2 ? `U2: ${match.umpire2}` : null,
                    match.thirdUmpire ? `3rd: ${match.thirdUmpire}` : null,
                    match.matchReferee ? `Ref: ${match.matchReferee}` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </dd>
              </div>
            </div>
          ) : null}
        </dl>
      </div>
    </div>
  );
}
