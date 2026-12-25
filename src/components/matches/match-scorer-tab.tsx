"use client";

import * as React from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  CircleDot,
  Cloud,
  CloudOff,
  Coins,
  Flag,
  Loader2,
  Lock,
  MoreHorizontal,
  PencilLine,
  Radio,
  RotateCcw,
  ShieldAlert,
  Trophy,
  UserCheck,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { BottomSheet } from "@/components/matches/bottom-sheet";
import { DeliveryBallPill } from "@/components/matches/delivery-badge";
import { TeamAvatar } from "@/components/matches/team-avatar";
import {
  SyncQueueSheet,
  type ScoringOwnershipState,
} from "@/components/matches/sync-queue-sheet";
import {
  CompleteMatchSheet,
  EditDeliverySheet,
  ExtraDeliverySheet,
  PenaltySheet,
  PlayerPickerSheet,
  WicketSheet,
  type ExtraSheetMode,
} from "@/components/matches/match-scorer-sheets";
import type {
  DeliveryQueueRecord,
  LocalDeliveryPayload,
} from "@/lib/scoring/local-db";
import type { SyncTelemetry } from "@/lib/scoring/sync-engine";
import type {
  InningsScorecardDTO,
  MatchFullScorecard,
} from "@/domain/repositories/scoring.repository";
import type { DismissalType, ExtraType } from "@/domain/types/database";
import {
  completeMatchAction,
  endInningsAction,
  recordPenaltyRunsAction,
  recordTossAction,
  setCreaseAction,
  undoLastDeliveryAction,
  correctDeliveryAction,
} from "@/app/actions/phase5.actions";
import { calculateRunRate, formatOvers } from "@/lib/cricket/rules";

interface MatchScorerTabProps {
  data: MatchFullScorecard;
  activeInn: InningsScorecardDTO | null;
  canScore: boolean;
  onRefreshState: () => Promise<MatchFullScorecard | null>;
  onNavigateTab: (tab: "overview" | "scoring" | "scorecard" | "commentary") => void;
  queue: DeliveryQueueRecord[];
  isOnline: boolean;
  isSyncing: boolean;
  telemetry: SyncTelemetry;
  ownership: ScoringOwnershipState | null;
  takingControl: boolean;
  onInstantScore: (inningsId: string, payload: LocalDeliveryPayload) => Promise<DeliveryQueueRecord>;
  onCancelPending: (clientEventId: string) => Promise<void>;
  onRetryAll: () => Promise<void>;
  onRetryItem: (clientEventId: string) => Promise<void>;
  onTakeControl: () => void;
}

type PickerTarget = "striker" | "non_striker" | "bowler" | null;

export function MatchScorerTab({
  data,
  activeInn,
  canScore,
  onRefreshState,
  onNavigateTab,
  queue,
  isOnline,
  isSyncing,
  telemetry,
  ownership,
  takingControl,
  onInstantScore,
  onCancelPending,
  onRetryAll,
  onRetryItem,
  onTakeControl,
}: MatchScorerTabProps) {
  const { match, innings, homeSquad, awaySquad } = data;
  const isCompleted = ["completed", "tied", "no_result", "abandoned"].includes(match.status);

  const battingSquad = React.useMemo(
    () =>
      activeInn
        ? activeInn.battingTeamId === match.homeTeamId
          ? homeSquad
          : awaySquad
        : homeSquad,
    [activeInn, match.homeTeamId, homeSquad, awaySquad]
  );

  const bowlingSquad = React.useMemo(
    () =>
      activeInn
        ? activeInn.bowlingTeamId === match.homeTeamId
          ? homeSquad
          : awaySquad
        : awaySquad,
    [activeInn, match.homeTeamId, homeSquad, awaySquad]
  );

  const [busy, setBusy] = React.useState<string | null>(null);
  const busyRef = React.useRef(false);
  const [feedback, setFeedback] = React.useState<{ type: "ok" | "err"; msg: string } | null>(null);
  const [flashBadge, setFlashBadge] = React.useState<{ label: string; tone: "four" | "six" | "wicket" } | null>(null);

  // Toss form state
  const [tossWinner, setTossWinner] = React.useState(match.homeTeamId);
  const [tossDecision, setTossDecision] = React.useState<"bat" | "bowl">("bat");

  // Sheets state
  const [pickerTarget, setPickerTarget] = React.useState<PickerTarget>(null);
  const [extraSheetMode, setExtraSheetMode] = React.useState<ExtraSheetMode>(null);
  const [wicketOpen, setWicketOpen] = React.useState(false);
  const [penaltyOpen, setPenaltyOpen] = React.useState(false);
  const [editOpen, setEditOpen] = React.useState(false);
  const [moreOpen, setMoreOpen] = React.useState(false);
  const [completeOpen, setCompleteOpen] = React.useState(false);
  const [confirmUndoOpen, setConfirmUndoOpen] = React.useState(false);
  const [confirmEndInnOpen, setConfirmEndInnOpen] = React.useState(false);
  const [syncSheetOpen, setSyncSheetOpen] = React.useState(false);

  const unackedForMatch = React.useMemo(
    () => queue.filter((r) => r.sync_status !== "SYNCED"),
    [queue]
  );
  const pendingForActiveInnings = React.useMemo(
    () =>
      activeInn
        ? unackedForMatch
            .filter((r) => r.innings_id === activeInn.id)
            .sort((a, b) => a.local_sequence - b.local_sequence)
        : [],
    [unackedForMatch, activeInn]
  );
  const failedCount = React.useMemo(
    () => unackedForMatch.filter((r) => r.sync_status === "FAILED").length,
    [unackedForMatch]
  );
  const latestPendingBall =
    pendingForActiveInnings.length > 0
      ? pendingForActiveInnings[pendingForActiveInnings.length - 1]
      : null;

  // Local free-hit flag synced cleanly from backend last-ball status
  const isFreeHit = Boolean(activeInn?.lastBallWasNoBall);

  // Local crease override so picking the next bowler (or batter) works INSTANTLY
  // and is never wiped back to NULL by an in-flight end-of-over delivery sync.
  const [localCrease, setLocalCrease] = React.useState<{
    inningsId: string;
    strikerId?: string;
    nonStrikerId?: string;
    bowlerId?: string;
    needsServerSync: boolean;
  } | null>(null);

  const activeLocalCrease =
    localCrease && activeInn && localCrease.inningsId === activeInn.id
      ? localCrease
      : null;

  // Resolve current crease players (preferring local override while syncing)
  const strikerId = activeLocalCrease?.strikerId ?? activeInn?.currentStrikerId ?? "";
  const nonStrikerId = activeLocalCrease?.nonStrikerId ?? activeInn?.currentNonStrikerId ?? "";
  const bowlerId = activeLocalCrease?.bowlerId ?? activeInn?.currentBowlerId ?? "";

  // Identify the bowler who just bowled the completed previous over
  const previousOverBowlerId = React.useMemo(() => {
    if (!activeInn) return null;
    const bpo = match.ballsPerOver || 6;
    if (activeInn.totalLegalBalls <= 0 || activeInn.totalLegalBalls % bpo !== 0) {
      return null;
    }
    const lastActive = activeInn.allDeliveries.find((d) => !d.isVoided);
    return lastActive?.bowlerId ?? null;
  }, [activeInn, match.ballsPerOver]);

  const needsSetup =
    Boolean(activeInn && activeInn.status !== "completed") &&
    (!strikerId || !nonStrikerId || !bowlerId);

  const strikerStats = activeInn?.battingRows.find((b) => b.playerId === strikerId) ?? null;
  const nonStrikerStats = activeInn?.battingRows.find((b) => b.playerId === nonStrikerId) ?? null;
  const bowlerStats = activeInn?.bowlingRows.find((bw) => bw.playerId === bowlerId) ?? null;

  const strikerName =
    strikerStats?.fullName ??
    battingSquad.find((p) => p.playerId === strikerId)?.fullName ??
    "Select striker";
  const nonStrikerName =
    nonStrikerStats?.fullName ??
    battingSquad.find((p) => p.playerId === nonStrikerId)?.fullName ??
    "Select non-striker";
  const bowlerName =
    bowlerStats?.fullName ??
    bowlingSquad.find((p) => p.playerId === bowlerId)?.fullName ??
    "Select bowler";

  const outPlayerIds = React.useMemo(
    () =>
      new Set(
        (activeInn?.battingRows ?? []).filter((b) => b.isOut).map((b) => b.playerId)
      ),
    [activeInn]
  );

  // Current over circular indicators (only active/non-voided deliveries in current over)
  const currentOverDeliveries = React.useMemo(() => {
    if (!activeInn) return [];
    const activeAsc = [...activeInn.allDeliveries].reverse().filter((d) => !d.isVoided);
    if (activeAsc.length === 0) return [];
    const ballsPerOver = match.ballsPerOver || 6;
    const isEndOfOver =
      activeInn.totalLegalBalls > 0 &&
      activeInn.totalLegalBalls % ballsPerOver === 0 &&
      activeAsc[activeAsc.length - 1]?.isLegal;
    const currentOverNo = Math.floor(activeInn.totalLegalBalls / ballsPerOver) + 1;
    const targetOver = isEndOfOver ? currentOverNo - 1 : currentOverNo;
    return activeAsc.filter((d) => d.overNumber === targetOver);
  }, [activeInn, match.ballsPerOver]);

  const overCompleteAwaitingBowler =
    Boolean(activeInn && activeInn.status === "in_progress") &&
    activeInn!.totalLegalBalls > 0 &&
    !bowlerId;

  // Automatically clear localCrease once pending deliveries finish AND server sync succeeds
  const flushCreaseRef = React.useRef(false);
  React.useEffect(() => {
    if (
      !activeInn ||
      !activeLocalCrease ||
      !activeLocalCrease.needsServerSync ||
      pendingForActiveInnings.length > 0 ||
      !isOnline ||
      flushCreaseRef.current
    ) {
      return;
    }
    const nextStriker = activeLocalCrease.strikerId ?? activeInn.currentStrikerId ?? "";
    const nextNonStriker = activeLocalCrease.nonStrikerId ?? activeInn.currentNonStrikerId ?? "";
    const nextBowler = activeLocalCrease.bowlerId ?? activeInn.currentBowlerId ?? null;
    if (!nextStriker || !nextNonStriker || nextStriker === nextNonStriker) return;

    flushCreaseRef.current = true;
    setCreaseAction({
      matchId: match.id,
      matchInningsId: activeInn.id,
      strikerId: nextStriker,
      nonStrikerId: nextNonStriker,
      bowlerId: nextBowler,
    })
      .then(async (res) => {
        if (res.success) {
          await onRefreshState();
          setLocalCrease((prev) =>
            prev && prev.inningsId === activeInn.id ? null : prev
          );
        }
      })
      .finally(() => {
        flushCreaseRef.current = false;
      });
  }, [activeInn, activeLocalCrease, pendingForActiveInnings.length, isOnline, match.id, onRefreshState]);

  // Auto-open bowler picker once when an over completes
  const prevAwaitingBowlerRef = React.useRef(false);
  React.useEffect(() => {
    if (
      overCompleteAwaitingBowler &&
      !prevAwaitingBowlerRef.current &&
      canScore &&
      !wicketOpen &&
      !extraSheetMode
    ) {
      const t = window.setTimeout(() => {
        setPickerTarget("bowler");
      }, 250);
      prevAwaitingBowlerRef.current = overCompleteAwaitingBowler;
      return () => window.clearTimeout(t);
    }
    prevAwaitingBowlerRef.current = overCompleteAwaitingBowler;
  }, [overCompleteAwaitingBowler, canScore, wicketOpen, extraSheetMode]);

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

  const triggerFlash = React.useCallback((label: string, tone: "four" | "six" | "wicket") => {
    setFlashBadge({ label, tone });
    window.setTimeout(() => {
      setFlashBadge((prev) => (prev?.label === label ? null : prev));
    }, 1500);
  }, []);

  // Auto-dismiss success feedback after 3.5s so the screen stays calm
  React.useEffect(() => {
    if (!feedback || feedback.type === "err") return;
    const t = window.setTimeout(() => setFeedback(null), 3500);
    return () => window.clearTimeout(t);
  }, [feedback]);

  const runServerAction = async (
    key: string,
    fn: () => Promise<{ success: boolean; error?: string }>,
    okMsg: string,
    afterSuccess?: () => Promise<void> | void
  ): Promise<boolean> => {
    if (busyRef.current) return false;
    busyRef.current = true;
    setFeedback(null);
    setBusy(key);
    try {
      const res = await fn();
      if (!res.success) {
        setFeedback({ type: "err", msg: res.error ?? "Action failed. Please try again." });
        return false;
      }
      if (afterSuccess) {
        await afterSuccess();
      }
      await onRefreshState();
      setFeedback({ type: "ok", msg: okMsg });
      return true;
    } catch (err) {
      setFeedback({
        type: "err",
        msg: err instanceof Error ? err.message : "Network error. Please retry.",
      });
      return false;
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  };

  // Validate crease before scoring
  const ensureReadyToScore = (): boolean => {
    if (!activeInn) return false;
    if (!strikerId) {
      setPickerTarget("striker");
      return false;
    }
    if (!nonStrikerId) {
      setPickerTarget("non_striker");
      return false;
    }
    if (!bowlerId) {
      setPickerTarget("bowler");
      return false;
    }
    return true;
  };

  const handleQuickRun = async (runsOffBat: number) => {
    if (!activeInn || !ensureReadyToScore()) return;
    // Clear local crease override now that this delivery snapshot carries the chosen players
    setLocalCrease(null);
    // INSTANT 0ms optimistic update -> IndexedDB -> non-blocking background sync
    void onInstantScore(activeInn.id, {
      bowlerId,
      strikerId,
      nonStrikerId,
      runsOffBat,
      extras: [],
      dismissalType: null,
      dismissedPlayerId: null,
      fielderId: null,
      isFreeHit,
    });
    if (runsOffBat === 4) {
      triggerFlash("FOUR!", "four");
      setFeedback({ type: "ok", msg: "FOUR saved locally — syncing…" });
    } else if (runsOffBat === 6) {
      triggerFlash("SIX!", "six");
      setFeedback({ type: "ok", msg: "SIX saved locally — syncing…" });
    } else {
      setFeedback({
        type: "ok",
        msg:
          runsOffBat === 0
            ? "Dot ball saved locally."
            : `${runsOffBat} run${runsOffBat === 1 ? "" : "s"} saved locally.`,
      });
    }
  };

  const handleExtraSubmit = async (payload: {
    runsOffBat: number;
    extras: Array<{ type: ExtraType; runs: number }>;
    dismissalType: DismissalType | null;
    dismissedPlayerId: string | null;
    fielderId: string | null;
    incomingBatterId: string | null;
    replaceAsStriker: boolean;
    nextFreeHit: boolean;
  }) => {
    if (!activeInn || !ensureReadyToScore()) return;
    setLocalCrease(null);
    setExtraSheetMode(null);
    void onInstantScore(activeInn.id, {
      bowlerId,
      strikerId,
      nonStrikerId,
      runsOffBat: payload.runsOffBat,
      extras: payload.extras,
      dismissalType: payload.dismissalType,
      dismissedPlayerId: payload.dismissedPlayerId,
      fielderId: payload.fielderId,
      isFreeHit,
      incomingBatterId: payload.incomingBatterId,
      replaceAsStriker: payload.replaceAsStriker,
    });
    if (payload.dismissalType) triggerFlash("WICKET!", "wicket");
    setFeedback({
      type: "ok",
      msg: payload.dismissalType
        ? "Extra + Run Out saved locally — syncing…"
        : payload.nextFreeHit
          ? "No Ball saved — next ball is Free Hit!"
          : "Extra saved locally — syncing…",
    });
  };

  const handleWicketSubmit = async (payload: {
    dismissalType: DismissalType;
    dismissedPlayerId: string;
    fielderId: string | null;
    runsOffBat: number;
    incomingBatterId: string | null;
    replaceAsStriker: boolean;
  }) => {
    if (!activeInn || !ensureReadyToScore()) return;
    setLocalCrease(null);
    setWicketOpen(false);
    void onInstantScore(activeInn.id, {
      bowlerId,
      strikerId,
      nonStrikerId,
      runsOffBat: payload.runsOffBat,
      extras: [],
      dismissalType: payload.dismissalType,
      dismissedPlayerId: payload.dismissedPlayerId,
      fielderId: payload.fielderId,
      isFreeHit,
      incomingBatterId: payload.incomingBatterId,
      replaceAsStriker: payload.replaceAsStriker,
    });
    triggerFlash("WICKET!", "wicket");
    setFeedback({ type: "ok", msg: "WICKET saved locally — syncing…" });
  };

  const handleSelectCreasePlayer = async (target: PickerTarget, playerId: string) => {
    if (!activeInn || !target) return;
    const nextStriker =
      target === "striker"
        ? playerId
        : strikerId || battingSquad.find((p) => p.playerId !== playerId)?.playerId || "";
    const nextNonStriker =
      target === "non_striker"
        ? playerId
        : nonStrikerId || battingSquad.find((p) => p.playerId !== nextStriker)?.playerId || "";
    const nextBowler =
      target === "bowler" ? playerId : bowlerId || bowlingSquad[0]?.playerId || "";

    if (!nextStriker || !nextNonStriker || !nextBowler) {
      setPickerTarget(null);
      setFeedback({ type: "err", msg: "Ensure both teams have players in their squad first." });
      return;
    }

    // Apply IMMEDIATELY so selecting next bowler works instantly (even offline or while ball 0.6 syncs)
    setLocalCrease({
      inningsId: activeInn.id,
      strikerId: nextStriker,
      nonStrikerId: nextNonStriker,
      bowlerId: nextBowler,
      needsServerSync: true,
    });
    setPickerTarget(null);
    setFeedback({
      type: "ok",
      msg:
        target === "bowler"
          ? `Bowler set to ${bowlingSquad.find((p) => p.playerId === nextBowler)?.fullName ?? "selected bowler"}.`
          : "Batter updated.",
    });

    // If queue is clear and online, persist immediately; otherwise the deferred effect
    // writes setCreaseAction right after the previous over's last ball finishes syncing!
    if (pendingForActiveInnings.length === 0 && isOnline) {
      flushCreaseRef.current = true;
      try {
        const res = await setCreaseAction({
          matchId: match.id,
          matchInningsId: activeInn.id,
          strikerId: nextStriker,
          nonStrikerId: nextNonStriker,
          bowlerId: nextBowler,
        });
        if (res.success) {
          await onRefreshState();
          setLocalCrease((prev) =>
            prev && prev.inningsId === activeInn.id ? null : prev
          );
        } else {
          setFeedback({ type: "err", msg: res.error ?? "Could not save player selection." });
        }
      } finally {
        flushCreaseRef.current = false;
      }
    }
  };

  const handleSwapStrike = async () => {
    if (!activeInn || !strikerId || !nonStrikerId || !bowlerId) return;
    setLocalCrease({
      inningsId: activeInn.id,
      strikerId: nonStrikerId,
      nonStrikerId: strikerId,
      bowlerId,
      needsServerSync: true,
    });
    setFeedback({ type: "ok", msg: "Strike rotated." });
    if (pendingForActiveInnings.length === 0 && isOnline) {
      const ok = await runServerAction(
        "swap-strike",
        () =>
          setCreaseAction({
            matchId: match.id,
            matchInningsId: activeInn.id,
            strikerId: nonStrikerId,
            nonStrikerId: strikerId,
            bowlerId,
          }),
        "Strike rotated."
      );
      if (ok) {
        setLocalCrease((prev) =>
          prev && prev.inningsId === activeInn.id ? null : prev
        );
      }
    }
  };

  // --- Read-only viewer message ---
  if (!canScore) {
    return (
      <div className="space-y-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 text-center shadow-sm">
          <p className="text-sm font-bold text-slate-900">View-only access</p>
          <p className="mt-1 text-xs text-slate-500">
            Only Super Admin, Tournament Admin, or an assigned Scorer can record deliveries.
          </p>
          <div className="mt-4 flex justify-center gap-2">
            <Button variant="outline" size="md" onClick={() => onNavigateTab("scorecard")}>
              View Scorecard
            </Button>
            <Button variant="navy" size="md" onClick={() => onNavigateTab("commentary")}>
              Commentary
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // --- Toss setup screen ---
  if (!match.tossWinnerTeamId) {
    return (
      <div className="rounded-2xl border border-emerald-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex items-center gap-2.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
            <Coins className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900">Record Toss to Start Scoring</h3>
            <p className="text-xs text-slate-500">Creates Innings 1 &amp; Innings 2 automatically</p>
          </div>
        </div>

        <div className="space-y-4">
          <div>
            <p className="mb-2 text-xs font-semibold text-slate-600">Toss Winner</p>
            <div className="grid grid-cols-2 gap-2.5">
              {[
                { id: match.homeTeamId, name: match.homeTeamName, code: match.homeTeamCode, logo: match.homeTeamLogoUrl, color: match.homeTeamColor },
                { id: match.awayTeamId, name: match.awayTeamName, code: match.awayTeamCode, logo: match.awayTeamLogoUrl, color: match.awayTeamColor },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTossWinner(t.id)}
                  className={`flex min-h-[64px] flex-col items-center justify-center gap-1.5 rounded-xl border-2 px-3 py-2 text-center transition-colors ${
                    tossWinner === t.id
                      ? "border-emerald-500 bg-emerald-50 text-emerald-950"
                      : "border-slate-200 bg-white text-slate-700"
                  }`}
                >
                  <TeamAvatar name={t.name} code={t.code} logoUrl={t.logo} color={t.color} size="sm" />
                  <span className="truncate text-xs font-bold">{t.code}</span>
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="mb-2 text-xs font-semibold text-slate-600">Elected To</p>
            <div className="grid grid-cols-2 gap-2.5">
              {(["bat", "bowl"] as const).map((dec) => (
                <button
                  key={dec}
                  type="button"
                  onClick={() => setTossDecision(dec)}
                  className={`min-h-[48px] rounded-xl text-sm font-bold capitalize ring-1 transition-colors ${
                    tossDecision === dec
                      ? "bg-[#0a1628] text-white ring-[#0a1628]"
                      : "bg-slate-50 text-slate-700 ring-slate-200"
                  }`}
                >
                  {dec} First
                </button>
              ))}
            </div>
          </div>

          {feedback ? (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{feedback.msg}</span>
            </div>
          ) : null}

          <Button
            size="lg"
            className="h-12 w-full rounded-xl font-bold"
            disabled={busy === "toss"}
            onClick={() =>
              runServerAction(
                "toss",
                () =>
                  recordTossAction({
                    matchId: match.id,
                    tossWinnerTeamId: tossWinner,
                    tossDecision,
                  }),
                "Toss saved — pick opening batters & bowler!"
              )
            }
          >
            {busy === "toss" ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Save Toss &amp; Open Innings
          </Button>
        </div>
      </div>
    );
  }

  // --- Match completed state ---
  if (isCompleted || !activeInn) {
    return (
      <div className="rounded-2xl border border-emerald-200 bg-white p-6 text-center shadow-sm">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700">
          <Trophy className="h-6 w-6" />
        </div>
        <h3 className="text-base font-bold text-slate-900">
          {isCompleted ? "Match Completed" : "No Active Innings"}
        </h3>
        <p className="mt-1 text-sm font-medium text-emerald-700">
          {match.resultSummary ?? "Scoring is finished for this match."}
        </p>
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          <Button variant="outline" size="md" onClick={() => onNavigateTab("overview")}>
            Match Overview
          </Button>
          <Button variant="navy" size="md" onClick={() => onNavigateTab("scorecard")}>
            Full Scorecard
          </Button>
        </div>
      </div>
    );
  }

  // --- Innings break (first innings ended, second not started) ---
  const showStartNextInningsBanner =
    activeInn.inningsNumber === 2 && activeInn.status === "not_started" && needsSetup;

  return (
    <div className="space-y-3 pb-24 lg:pb-4">
      {/* A + B: Compact Match Header & Prominent Live Scoreboard */}
      <div className="relative overflow-hidden rounded-2xl bg-[#0a1628] text-white shadow-sm">
        <div className="flex items-center justify-between gap-2 border-b border-white/10 px-4 py-2 text-[11px]">
          <div className="flex min-w-0 items-center gap-2">
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/20 px-2 py-0.5 font-bold uppercase text-emerald-300 ring-1 ring-emerald-400/30">
              <Radio className="h-2.5 w-2.5" />
              Inn {activeInn.inningsNumber}
            </span>
            <span className="truncate font-medium text-slate-300">
              {activeInn.battingTeamCode} vs {activeInn.bowlingTeamCode}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            {isFreeHit ? (
              <span className="shrink-0 rounded-full bg-sky-400 px-2 py-0.5 text-[10px] font-extrabold uppercase text-[#060e1a]">
                Free Hit
              </span>
            ) : null}
            <button
              type="button"
              onClick={() => setSyncSheetOpen(true)}
              className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold transition-colors ${
                failedCount > 0
                  ? "bg-rose-500/90 text-white"
                  : !isOnline
                    ? "bg-amber-400 text-[#060e1a]"
                    : isSyncing
                      ? "bg-sky-400/25 text-sky-200 ring-1 ring-sky-300/40"
                      : unackedForMatch.length > 0
                        ? "bg-amber-500/25 text-amber-200 ring-1 ring-amber-400/40"
                        : "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/30"
              }`}
            >
              {failedCount > 0 ? (
                <>
                  <AlertTriangle className="h-3 w-3" />
                  Sync issue ({failedCount})
                </>
              ) : !isOnline ? (
                <>
                  <CloudOff className="h-3 w-3" />
                  Offline{unackedForMatch.length > 0 ? ` · ${unackedForMatch.length}` : ""}
                </>
              ) : isSyncing ? (
                <>
                  <Loader2 className="h-3 w-3 animate-spin" />
                  Syncing ({unackedForMatch.length})
                </>
              ) : unackedForMatch.length > 0 ? (
                <>
                  <Cloud className="h-3 w-3" />
                  Saved locally ({unackedForMatch.length})
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-3 w-3" />
                  Synced
                </>
              )}
            </button>
          </div>
        </div>

        <div className="flex items-end justify-between gap-3 px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <TeamAvatar
                name={activeInn.battingTeamName}
                code={activeInn.battingTeamCode}
                logoUrl={activeInn.battingTeamLogoUrl}
                color={activeInn.battingTeamColor}
                size="sm"
              />
              <span className="truncate text-xs font-bold uppercase tracking-wide text-slate-200 sm:text-sm">
                {activeInn.battingTeamName}
              </span>
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <motion.span
                key={`${activeInn.totalRuns}-${activeInn.totalWickets}`}
                initial={{ opacity: 0.7, y: -3 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.16 }}
                className="tabular-nums text-4xl font-extrabold leading-none tracking-tight text-white sm:text-5xl"
              >
                {activeInn.totalRuns}/{activeInn.totalWickets}
              </motion.span>
              <span className="tabular-nums text-sm font-semibold text-emerald-300 sm:text-base">
                ({formatOvers(activeInn.totalLegalBalls, match.ballsPerOver)})
              </span>
            </div>
          </div>

          <div className="shrink-0 text-right text-[11px] leading-relaxed text-slate-300">
            <p>
              CRR{" "}
              <strong className="tabular-nums text-white">
                {calculateRunRate(
                  activeInn.totalRuns,
                  activeInn.totalLegalBalls,
                  match.ballsPerOver
                )}
              </strong>
            </p>
            {activeInn.targetRuns != null ? (
              <>
                <p>
                  Target{" "}
                  <strong className="tabular-nums text-amber-300">
                    {activeInn.targetRuns}
                  </strong>
                </p>
                {rrrText ? (
                  <p>
                    RRR <strong className="tabular-nums text-emerald-300">{rrrText}</strong>
                  </p>
                ) : null}
              </>
            ) : (
              <p className="text-slate-400">of {activeInn.maxOvers} ov</p>
            )}
          </div>
        </div>

        {/* Boundary / Wicket Flash Overlay Pill */}
        <AnimatePresence>
          {flashBadge ? (
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 6 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95 }}
              transition={{ duration: 0.18 }}
              className={`absolute top-11 right-4 rounded-full px-3 py-1 text-xs font-extrabold tracking-wide shadow-md ${
                flashBadge.tone === "wicket"
                  ? "bg-rose-600 text-white"
                  : flashBadge.tone === "six"
                    ? "bg-emerald-400 text-[#060e1a]"
                    : "bg-emerald-600 text-white"
              }`}
            >
              {flashBadge.label}
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>

      {/* Single-Writer Ownership Conflict Banner */}
      {ownership?.lockedByOther ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-900">
          <span className="inline-flex items-center gap-1.5 font-semibold">
            <Lock className="h-4 w-4 shrink-0 text-rose-600" />
            <strong>{ownership.ownerName ?? "Another scorer"}</strong> holds scoring control on another device.
          </span>
          <Button size="sm" variant="danger" disabled={takingControl || !isOnline} onClick={onTakeControl}>
            {takingControl ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            Take Control
          </Button>
        </div>
      ) : null}

      {/* Inline Sync Error / Stuck Queue Banner */}
      {(() => {
        const firstErrorItem = unackedForMatch.find((r) => r.last_error);
        if (!firstErrorItem && failedCount === 0) return null;
        return (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950">
            <span className="inline-flex min-w-0 items-start gap-1.5 font-medium">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <span className="min-w-0 break-words">
                <strong>Not synced yet ({unackedForMatch.length} queued):</strong>{" "}
                {firstErrorItem?.last_error ?? "Tap Sync Now to send to viewers."}
              </span>
            </span>
            <div className="flex shrink-0 items-center gap-1.5">
              <Button size="sm" variant="outline" onClick={() => setSyncSheetOpen(true)}>
                Details
              </Button>
              <Button
                size="sm"
                disabled={!isOnline || isSyncing}
                onClick={() => void onRetryAll()}
              >
                {isSyncing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                Sync Now
              </Button>
            </div>
          </div>
        );
      })()}

      {/* Inline Feedback Banner */}
      <AnimatePresence>
        {feedback ? (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-xs font-medium ${
              feedback.type === "ok"
                ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                : "border-rose-200 bg-rose-50 text-rose-800"
            }`}
          >
            {feedback.type === "ok" ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            ) : (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            )}
            <span className="flex-1">{feedback.msg}</span>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* Over Complete / Setup Prompt */}
      {showStartNextInningsBanner ? (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-950">
          <span className="font-semibold">
            Innings 2 ready! Select opening batters &amp; bowler to chase {activeInn.targetRuns}.
          </span>
          <Button size="sm" onClick={() => setPickerTarget(!strikerId ? "striker" : !nonStrikerId ? "non_striker" : "bowler")}>
            Select
          </Button>
        </div>
      ) : overCompleteAwaitingBowler ? (
        <button
          type="button"
          onClick={() => setPickerTarget("bowler")}
          className="flex min-h-[46px] w-full items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 text-left text-xs font-bold text-amber-900 active:scale-[0.99]"
        >
          <span>Over complete — tap to select next bowler</span>
          <span className="rounded-lg bg-amber-500 px-2.5 py-1 text-[11px] text-white">
            Choose
          </span>
        </button>
      ) : null}

      {/* C. Current Batters Card */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-100 px-3.5 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
          <span>Batters (tap to change)</span>
          <div className="flex items-center gap-3">
            <span className="w-8 text-right">R(B)</span>
            <span className="hidden w-9 text-right sm:inline">4s/6s</span>
            <span className="w-8 text-right">SR</span>
          </div>
        </div>

        <div className="divide-y divide-slate-100">
          {[
            {
              key: "striker" as const,
              isStriker: true,
              name: strikerName,
              stats: strikerStats,
              missing: !strikerId,
            },
            {
              key: "non_striker" as const,
              isStriker: false,
              name: nonStrikerName,
              stats: nonStrikerStats,
              missing: !nonStrikerId,
            },
          ].map((row) => (
            <button
              key={row.key}
              type="button"
              onClick={() => setPickerTarget(row.key)}
              className={`flex min-h-[48px] w-full items-center justify-between gap-2 px-3.5 py-2 text-left transition-colors active:bg-slate-100 ${
                row.isStriker ? "bg-emerald-50/50" : "bg-white hover:bg-slate-50"
              }`}
            >
              <div className="flex min-w-0 items-center gap-2">
                {row.isStriker ? (
                  <CircleDot className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                ) : (
                  <span className="h-3.5 w-3.5 shrink-0" />
                )}
                <span
                  className={`truncate text-sm ${
                    row.missing
                      ? "font-medium italic text-amber-700"
                      : row.isStriker
                        ? "font-bold text-slate-900"
                        : "font-semibold text-slate-700"
                  }`}
                >
                  {row.name}
                </span>
              </div>

              <div className="flex shrink-0 items-center gap-3 tabular-nums">
                <span className="w-12 text-right text-xs">
                  <strong className="text-sm font-extrabold text-slate-900">
                    {row.stats?.runs ?? 0}
                  </strong>
                  <span className="text-slate-500">({row.stats?.ballsFaced ?? 0})</span>
                </span>
                <span className="hidden w-9 text-right text-[11px] text-slate-500 sm:inline">
                  {row.stats?.fours ?? 0}/{row.stats?.sixes ?? 0}
                </span>
                <span className="w-8 text-right text-[11px] font-medium text-slate-600">
                  {row.stats ? row.stats.strikeRate.toFixed(0) : "0"}
                </span>
              </div>
            </button>
          ))}
        </div>

        {/* D. Current Bowler Row */}
        <button
          type="button"
          onClick={() => setPickerTarget("bowler")}
          className="flex min-h-[48px] w-full items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/80 px-3.5 py-2 text-left transition-colors hover:bg-slate-100 active:bg-slate-200/60"
        >
          <div className="flex min-w-0 items-center gap-2">
            <span className="rounded bg-[#0a1628] px-1.5 py-0.5 text-[9px] font-bold uppercase text-emerald-300">
              Bowl
            </span>
            <span
              className={`truncate text-sm font-semibold ${
                !bowlerId ? "italic text-amber-700" : "text-slate-900"
              }`}
            >
              {bowlerName}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2.5 text-xs tabular-nums text-slate-600">
            <span>
              <strong className="text-slate-900">{bowlerStats?.oversDisplay ?? 0}</strong>-
              {bowlerStats?.maidens ?? 0}-{bowlerStats?.runsConceded ?? 0}-
              <strong className="text-emerald-700">{bowlerStats?.wickets ?? 0}</strong>
            </span>
            <span className="rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 ring-1 ring-slate-200">
              {bowlerStats ? bowlerStats.economy.toFixed(1) : "0.0"}
            </span>
          </div>
        </button>
      </div>

      {/* E. Current Over Ball-by-Ball Strip */}
      <div className="flex items-center gap-2.5 rounded-2xl border border-slate-200 bg-white px-3.5 py-2.5 shadow-sm">
        <span className="shrink-0 text-[10px] font-bold uppercase tracking-wider text-slate-500">
          This Over
        </span>
        <div className="flex flex-1 items-center gap-1.5 overflow-x-auto no-scrollbar">
          {currentOverDeliveries.length === 0 ? (
            <span className="text-xs text-slate-400">Ready for next over</span>
          ) : (
            currentOverDeliveries.map((d) => <DeliveryBallPill key={d.id} delivery={d} size="sm" />)
          )}
        </div>
        <button
          type="button"
          onClick={handleSwapStrike}
          disabled={!strikerId || !nonStrikerId || !bowlerId || busy !== null}
          title="Swap strike"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700 transition-colors hover:bg-slate-100 active:scale-95 disabled:opacity-40"
        >
          <ArrowLeftRight className="h-4 w-4" />
        </button>
      </div>

      {/* F. Large Mobile-First Scoring Keypad (3-Column Grid) */}
      <div className="space-y-2.5 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4">
        {/* Primary Runs: 0, 1, 2, 3, 4, 6 */}
        <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-6">
          {[0, 1, 2, 3, 4, 6].map((runs) => {
            const isFour = runs === 4;
            const isSix = runs === 6;
            const isLoading = busy === `run-${runs}`;
            return (
              <button
                key={runs}
                type="button"
                disabled={busy !== null}
                onClick={() => handleQuickRun(runs)}
                className={`flex h-15 min-h-[58px] flex-col items-center justify-center rounded-2xl font-extrabold shadow-sm transition-transform active:scale-95 disabled:opacity-50 ${
                  isFour
                    ? "bg-emerald-600 text-white hover:bg-emerald-700"
                    : isSix
                      ? "bg-[#0a1628] text-emerald-300 hover:bg-[#11223d]"
                      : "border border-slate-200 bg-slate-50 text-slate-900 hover:bg-slate-100"
                }`}
              >
                {isLoading ? (
                  <Loader2 className="h-6 w-6 animate-spin" />
                ) : (
                  <>
                    <span className="tabular-nums text-2xl leading-none">{runs}</span>
                    {isFour || isSix ? (
                      <span className="mt-0.5 text-[9px] font-bold uppercase tracking-wider opacity-85">
                        {isFour ? "Four" : "Six"}
                      </span>
                    ) : null}
                  </>
                )}
              </button>
            );
          })}
        </div>

        {/* Secondary Special Deliveries & WICKET */}
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => {
              if (!ensureReadyToScore()) return;
              setExtraSheetMode("wide");
            }}
            className="flex min-h-[48px] items-center justify-center rounded-xl border border-amber-200 bg-amber-50 text-xs font-bold text-amber-900 transition-transform hover:bg-amber-100 active:scale-95 disabled:opacity-50"
          >
            Wide
          </button>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => {
              if (!ensureReadyToScore()) return;
              setExtraSheetMode("no_ball");
            }}
            className="flex min-h-[48px] items-center justify-center rounded-xl border border-amber-200 bg-amber-50 text-xs font-bold text-amber-900 transition-transform hover:bg-amber-100 active:scale-95 disabled:opacity-50"
          >
            No Ball
          </button>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => {
              if (!ensureReadyToScore()) return;
              setExtraSheetMode("bye");
            }}
            className="flex min-h-[48px] items-center justify-center rounded-xl border border-sky-200 bg-sky-50 text-xs font-bold text-sky-900 transition-transform hover:bg-sky-100 active:scale-95 disabled:opacity-50"
          >
            Bye
          </button>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => {
              if (!ensureReadyToScore()) return;
              setExtraSheetMode("leg_bye");
            }}
            className="flex min-h-[48px] items-center justify-center rounded-xl border border-sky-200 bg-sky-50 text-xs font-bold text-sky-900 transition-transform hover:bg-sky-100 active:scale-95 disabled:opacity-50"
          >
            Leg Bye
          </button>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => setPenaltyOpen(true)}
            className="flex min-h-[48px] items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-700 transition-transform hover:bg-slate-100 active:scale-95 disabled:opacity-50"
          >
            Penalty
          </button>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => {
              if (!ensureReadyToScore()) return;
              setWicketOpen(true);
            }}
            className="flex min-h-[48px] items-center justify-center rounded-xl bg-rose-600 text-xs font-extrabold uppercase tracking-wide text-white shadow-sm transition-transform hover:bg-rose-700 active:scale-95 disabled:opacity-50"
          >
            Wicket
          </button>
        </div>
      </div>

      {/* Bottom Action Bar (Fixed on mobile with safe-area padding, inline on desktop) */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 px-3 pt-2 pb-safe-bar shadow-[0_-4px_20px_rgba(15,23,42,0.06)] backdrop-blur lg:static lg:z-auto lg:rounded-2xl lg:border lg:bg-white lg:p-2 lg:shadow-sm">
        <div className="mx-auto grid max-w-2xl grid-cols-3 gap-2 pb-2 lg:max-w-none lg:pb-0">
          <button
            type="button"
            disabled={busy !== null || activeInn.allDeliveries.filter((d) => !d.isVoided).length === 0}
            onClick={() => setConfirmUndoOpen(true)}
            className="flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-800 transition-colors hover:bg-slate-100 active:scale-95 disabled:opacity-40"
          >
            <RotateCcw className="h-4 w-4" />
            Undo
          </button>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => setMoreOpen(true)}
            className="flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-800 transition-colors hover:bg-slate-50 active:scale-95 disabled:opacity-40"
          >
            <MoreHorizontal className="h-4 w-4" />
            More
          </button>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => setConfirmEndInnOpen(true)}
            className="flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl bg-[#0a1628] text-xs font-bold text-white transition-colors hover:bg-[#11223d] active:scale-95 disabled:opacity-40"
          >
            <Flag className="h-4 w-4 text-emerald-400" />
            End Innings
          </button>
        </div>
      </div>

      {/* ---------------- Bottom Sheets ---------------- */}

      <PlayerPickerSheet
        open={pickerTarget === "striker"}
        onClose={() => setPickerTarget(null)}
        title="Select Striker"
        subtitle={activeInn.battingTeamName}
        players={battingSquad}
        selectedId={strikerId || null}
        disabledIds={[nonStrikerId, ...Array.from(outPlayerIds)].filter(Boolean)}
        busy={busy === "crease"}
        onSelect={(id) => handleSelectCreasePlayer("striker", id)}
      />

      <PlayerPickerSheet
        open={pickerTarget === "non_striker"}
        onClose={() => setPickerTarget(null)}
        title="Select Non-Striker"
        subtitle={activeInn.battingTeamName}
        players={battingSquad}
        selectedId={nonStrikerId || null}
        disabledIds={[strikerId, ...Array.from(outPlayerIds)].filter(Boolean)}
        busy={busy === "crease"}
        onSelect={(id) => handleSelectCreasePlayer("non_striker", id)}
      />

      <PlayerPickerSheet
        open={pickerTarget === "bowler"}
        onClose={() => setPickerTarget(null)}
        title={overCompleteAwaitingBowler ? "Select Next Over Bowler" : "Select Bowler"}
        subtitle={
          overCompleteAwaitingBowler && previousOverBowlerId && bowlingSquad.length > 1
            ? `${activeInn.bowlingTeamName} · Previous bowler cannot bowl consecutive overs`
            : activeInn.bowlingTeamName
        }
        players={bowlingSquad}
        selectedId={bowlerId || null}
        disabledIds={
          previousOverBowlerId && bowlingSquad.length > 1
            ? [previousOverBowlerId]
            : []
        }
        disabledLabel="Bowled previous over"
        busy={busy === "crease"}
        onSelect={(id) => handleSelectCreasePlayer("bowler", id)}
      />

      <ExtraDeliverySheet
        mode={extraSheetMode}
        onClose={() => setExtraSheetMode(null)}
        battingSquad={battingSquad}
        bowlingSquad={bowlingSquad}
        strikerId={strikerId}
        nonStrikerId={nonStrikerId}
        busy={busy === "extra-submit"}
        onSubmit={handleExtraSubmit}
      />

      <WicketSheet
        open={wicketOpen}
        onClose={() => setWicketOpen(false)}
        battingSquad={battingSquad}
        bowlingSquad={bowlingSquad}
        strikerId={strikerId}
        nonStrikerId={nonStrikerId}
        isFreeHit={isFreeHit}
        outPlayerIds={outPlayerIds}
        busy={busy === "wicket-submit"}
        onSubmit={handleWicketSubmit}
      />

      <PenaltySheet
        open={penaltyOpen}
        onClose={() => setPenaltyOpen(false)}
        busy={busy === "penalty"}
        onSubmit={async (runs, reason) => {
          const ok = await runServerAction(
            "penalty",
            () =>
              recordPenaltyRunsAction({
                matchId: match.id,
                matchInningsId: activeInn.id,
                runs,
                reason,
              }),
            `Awarded +${runs} penalty runs.`
          );
          if (ok) setPenaltyOpen(false);
        }}
      />

      <EditDeliverySheet
        open={editOpen}
        onClose={() => setEditOpen(false)}
        deliveries={activeInn.allDeliveries}
        battingSquad={battingSquad}
        bowlingSquad={bowlingSquad}
        busy={busy === "edit-delivery"}
        onSubmit={async (payload) => {
          const ok = await runServerAction(
            "edit-delivery",
            () => correctDeliveryAction({ matchId: match.id, ...payload }),
            "Delivery corrected & stats recalculated."
          );
          if (ok) setEditOpen(false);
        }}
      />

      <CompleteMatchSheet
        open={completeOpen}
        onClose={() => setCompleteOpen(false)}
        data={data}
        innings={innings}
        busy={busy === "complete"}
        onSubmit={async (payload) => {
          const ok = await runServerAction(
            "complete",
            () => completeMatchAction({ matchId: match.id, ...payload }),
            "Match completed & points table updated!"
          );
          if (ok) {
            setCompleteOpen(false);
            onNavigateTab("overview");
          }
        }}
      />

      {/* More Actions Sheet */}
      <BottomSheet
        open={moreOpen}
        onClose={() => setMoreOpen(false)}
        title="More Scoring Actions"
        subtitle={`Innings #${activeInn.inningsNumber} · ${activeInn.battingTeamCode}`}
      >
        <div className="space-y-1.5">
          {[
            { icon: UserCheck, label: "Change Striker", sub: strikerName, onClick: () => { setMoreOpen(false); setPickerTarget("striker"); } },
            { icon: Users, label: "Change Non-Striker", sub: nonStrikerName, onClick: () => { setMoreOpen(false); setPickerTarget("non_striker"); } },
            { icon: ShieldAlert, label: "Change Bowler", sub: bowlerName, onClick: () => { setMoreOpen(false); setPickerTarget("bowler"); } },
            { icon: ArrowLeftRight, label: "Swap Strike", sub: `${strikerName} ↔ ${nonStrikerName}`, onClick: () => { setMoreOpen(false); handleSwapStrike(); } },
            { icon: PencilLine, label: "Edit Last Delivery", sub: "Audited delivery correction", onClick: () => { setMoreOpen(false); setEditOpen(true); } },
            { icon: Trophy, label: "Finish Match", sub: "Record winner & update points table", onClick: () => { setMoreOpen(false); setCompleteOpen(true); } },
          ].map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={item.onClick}
              className="flex min-h-[54px] w-full items-center gap-3 rounded-xl border border-slate-200 bg-white px-3.5 text-left transition-colors hover:bg-slate-50 active:scale-[0.99]"
            >
              <item.icon className="h-5 w-5 shrink-0 text-emerald-600" />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900">{item.label}</p>
                <p className="truncate text-[11px] text-slate-500">{item.sub}</p>
              </div>
            </button>
          ))}
        </div>
      </BottomSheet>

      {/* Confirm Undo Sheet */}
      <BottomSheet
        open={confirmUndoOpen}
        onClose={() => setConfirmUndoOpen(false)}
        title={latestPendingBall ? "Cancel Pending Ball?" : "Undo Last Delivery?"}
        subtitle={
          latestPendingBall
            ? "Removes the unsynced local ball immediately with zero server delay."
            : "Marks the latest active delivery as voided and recalculates the scorecard."
        }
        footer={
          <div className="grid grid-cols-2 gap-2.5">
            <Button variant="outline" size="lg" className="h-12" onClick={() => setConfirmUndoOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              size="lg"
              className="h-12 font-bold"
              disabled={busy === "undo"}
              onClick={async () => {
                if (latestPendingBall) {
                  await onCancelPending(latestPendingBall.client_event_id);
                  setConfirmUndoOpen(false);
                  setFeedback({ type: "ok", msg: "Pending delivery cancelled locally." });
                  return;
                }
                const ok = await runServerAction(
                  "undo",
                  () =>
                    undoLastDeliveryAction({
                      matchId: match.id,
                      matchInningsId: activeInn.id,
                    }),
                  "Last delivery undone & stats recalculated."
                );
                if (ok) setConfirmUndoOpen(false);
              }}
            >
              {busy === "undo" ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {latestPendingBall ? "Cancel Pending" : "Undo Ball"}
            </Button>
          </div>
        }
      >
        <p className="text-xs leading-relaxed text-slate-600">
          {latestPendingBall
            ? "This delivery has not been committed to the server yet, so removing it rolls back your local optimistic score cleanly."
            : "This preserves full audit history by voiding the delivery instead of hard-deleting it."}
        </p>
      </BottomSheet>

      <SyncQueueSheet
        open={syncSheetOpen}
        onClose={() => setSyncSheetOpen(false)}
        isOnline={isOnline}
        isSyncing={isSyncing}
        queue={queue}
        telemetry={telemetry}
        ownership={ownership}
        onRetryAll={() => void onRetryAll()}
        onRetryItem={(id) => void onRetryItem(id)}
        onRemoveItem={(id) => void onCancelPending(id)}
        onTakeControl={onTakeControl}
        takingControl={takingControl}
      />

      {/* Confirm End Innings Sheet */}
      <BottomSheet
        open={confirmEndInnOpen}
        onClose={() => setConfirmEndInnOpen(false)}
        title={`End Innings #${activeInn.inningsNumber}?`}
        subtitle={`${activeInn.battingTeamName}: ${activeInn.totalRuns}/${activeInn.totalWickets} (${formatOvers(activeInn.totalLegalBalls, match.ballsPerOver)} ov)`}
        footer={
          <div className="grid grid-cols-2 gap-2.5">
            <Button variant="outline" size="lg" className="h-12" onClick={() => setConfirmEndInnOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="navy"
              size="lg"
              className="h-12 font-bold"
              disabled={busy === "end-inn"}
              onClick={async () => {
                const ok = await runServerAction(
                  "end-inn",
                  () => endInningsAction(match.id, activeInn.id),
                  activeInn.inningsNumber === 1
                    ? "Innings 1 completed — target set for Innings 2!"
                    : "Innings completed!"
                );
                if (ok) setConfirmEndInnOpen(false);
              }}
            >
              {busy === "end-inn" ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              End Innings
            </Button>
          </div>
        }
      >
        <p className="text-xs leading-relaxed text-slate-600">
          {activeInn.inningsNumber === 1
            ? `This will set a target of ${activeInn.totalRuns + 1} for ${activeInn.bowlingTeamName} and move to the innings break.`
            : "After ending the second innings, you can finalize the match result from More → Finish Match."}
        </p>
      </BottomSheet>
    </div>
  );
}
