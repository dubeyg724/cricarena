"use client";

import * as React from "react";
import {
  AlertCircle,
  Ban,
  CheckCircle2,
  Clock,
  Gavel,
  History,
  Loader2,
  Pause,
  Play,
  Radio,
  RotateCcw,
  Square,
  Trophy,
  User,
  Wallet,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { LiveAuctionState, LiveLotDTO } from "@/domain/repositories/live-auction.repository";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import {
  controlAuctionSessionAction,
  finalizeLotAction,
  placeLiveBidAction,
  startAuctionPoolAction,
} from "@/app/actions/live-auction.actions";
import { formatINR, formatINRCompact, parseINRToPaise } from "@/lib/currency/inr";
import { formatDateTime } from "@/lib/utils";

interface LiveAuctionRoomProps {
  state: LiveAuctionState;
  currentUserId: string | null;
  isAdmin: boolean;
  initialPool?: string | null;
}

export function LiveAuctionRoom({ state, currentUserId, isAdmin, initialPool }: LiveAuctionRoomProps) {
  const [auctionState, setAuctionState] = React.useState<LiveAuctionState>(state);
  const { session, lots, currentLot, bidsForCurrentLot, teams, events } = auctionState;

  // Synchronize client clock offset with authoritative server UTC timestamp
  const clockOffsetMsRef = React.useRef<number>(
    new Date(state.serverTime).getTime() - Date.now()
  );
  const inFlightRef = React.useRef(false);
  const pendingFetchRef = React.useRef(false);
  const channelRef = React.useRef<ReturnType<
    ReturnType<typeof createBrowserSupabaseClient>["channel"]
  > | null>(null);
  const prevStateRef = React.useRef<LiveAuctionState>(state);

  const myCaptainTeam = React.useMemo(
    () => (currentUserId ? teams.find((t) => t.captainUserId === currentUserId) ?? null : null),
    [teams, currentUserId]
  );
  const myCaptainTeamIdRef = React.useRef<string | null>(myCaptainTeam?.id ?? null);
  React.useEffect(() => {
    myCaptainTeamIdRef.current = myCaptainTeam?.id ?? null;
  }, [myCaptainTeam?.id]);

  const [realtimeStatus, setRealtimeStatus] = React.useState<"connecting" | "live" | "offline">("connecting");
  const [busy, setBusy] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<{ type: "ok" | "err" | "info"; msg: string } | null>(null);
  const [secondsLeft, setSecondsLeft] = React.useState<number | null>(null);
  const [customBidINR, setCustomBidINR] = React.useState("");
  const [manualTeamId, setManualTeamId] = React.useState(teams[0]?.id ?? "");
  const [manualPriceINR, setManualPriceINR] = React.useState("");
  const [manualReason, setManualReason] = React.useState("");
  const [showManual, setShowManual] = React.useState(false);
  const [selectedPool, setSelectedPool] = React.useState<string>(initialPool || "__ALL__");

  // Sync props if SSR ever reloads (e.g. manual refresh)
  React.useEffect(() => {
    clockOffsetMsRef.current = new Date(state.serverTime).getTime() - Date.now();
    prevStateRef.current = state;
    setAuctionState(state);
  }, [state]);

  // Lightweight JSON state fetcher (coalesces concurrent bursts, zero full-page reload)
  const fetchLatestState = React.useCallback(async () => {
    if (inFlightRef.current) {
      pendingFetchRef.current = true;
      return;
    }
    inFlightRef.current = true;
    try {
      const res = await fetch(`/api/auctions/${session.id}/state`, {
        cache: "no-store",
        headers: { Accept: "application/json" },
      });
      if (!res.ok) return;
      const next = (await res.json()) as LiveAuctionState;
      clockOffsetMsRef.current = new Date(next.serverTime).getTime() - Date.now();

      const prev = prevStateRef.current;
      const prevLot = prev.currentLot;
      const nextLot = next.currentLot;
      const myTeamId = myCaptainTeamIdRef.current;

      // Provide live contextual feedback when state changes from remote participants
      if (prev.session.status === "live" && next.session.status === "paused") {
        setFeedback({ type: "info", msg: "Auction paused by Super Admin. Timer is preserved." });
      } else if (prev.session.status === "paused" && next.session.status === "live") {
        setFeedback({ type: "ok", msg: "Auction resumed!" });
      } else if (prev.session.status !== "completed" && next.session.status === "completed") {
        setFeedback({ type: "info", msg: "Auction completed." });
      } else if (
        prevLot &&
        nextLot &&
        prevLot.id === nextLot.id &&
        nextLot.bidSequence > prevLot.bidSequence &&
        nextLot.currentHighestBidPaise !== null
      ) {
        if (myTeamId && nextLot.currentHighestTeamId === myTeamId) {
          setFeedback({
            type: "ok",
            msg: `Your team holds the highest bid (${formatINR(nextLot.currentHighestBidPaise)})! Timer reset to ${next.session.timerSeconds}s.`,
          });
        } else if (myTeamId && prevLot.currentHighestTeamId === myTeamId) {
          setFeedback({
            type: "err",
            msg: `Outbid! ${nextLot.currentHighestTeamName ?? "Another team"} bid ${formatINR(nextLot.currentHighestBidPaise)}. Timer reset to ${next.session.timerSeconds}s.`,
          });
        } else {
          setFeedback({
            type: "info",
            msg: `New bid: ${nextLot.currentHighestTeamName ?? "Team"} — ${formatINR(nextLot.currentHighestBidPaise)}. Timer reset to ${next.session.timerSeconds}s.`,
          });
        }
      }

      prevStateRef.current = next;
      setAuctionState(next);
    } catch {
      // Keep current state intact during brief network drops; reconnect resyncs automatically
    } finally {
      inFlightRef.current = false;
      if (pendingFetchRef.current) {
        pendingFetchRef.current = false;
        void fetchLatestState();
      }
    }
  }, [session.id]);

  // Supabase Realtime subscription (postgres_changes + fast broadcast ping + reconnect sync)
  React.useEffect(() => {
    if (!isSupabaseConfigured()) {
      setRealtimeStatus("offline");
      return;
    }

    const supabase = createBrowserSupabaseClient();
    let fetchTimer: number | null = null;
    const scheduleSync = () => {
      if (fetchTimer !== null) return;
      fetchTimer = window.setTimeout(() => {
        fetchTimer = null;
        void fetchLatestState();
      }, 120);
    };

    const channel = supabase
      .channel(`auction-room-${session.id}`, {
        config: { broadcast: { self: false } },
      })
      .on("broadcast", { event: "sync" }, () => {
        void fetchLatestState();
      })
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "auction_sessions", filter: `id=eq.${session.id}` },
        scheduleSync
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "auction_players", filter: `auction_session_id=eq.${session.id}` },
        scheduleSync
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "auction_bids", filter: `auction_session_id=eq.${session.id}` },
        scheduleSync
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "auction_results", filter: `tournament_id=eq.${session.tournamentId}` },
        scheduleSync
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "auction_events", filter: `auction_session_id=eq.${session.id}` },
        scheduleSync
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "tournament_teams", filter: `tournament_id=eq.${session.tournamentId}` },
        scheduleSync
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "team_members", filter: `tournament_id=eq.${session.tournamentId}` },
        scheduleSync
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          setRealtimeStatus("live");
          // Immediately resync authoritative state upon initial connect & every reconnect
          void fetchLatestState();
        } else if (status === "CLOSED" || status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          setRealtimeStatus("offline");
        }
      });

    channelRef.current = channel;

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        void fetchLatestState();
      }
    };
    const handleOnline = () => {
      void fetchLatestState();
    };

    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("online", handleOnline);

    return () => {
      if (fetchTimer !== null) window.clearTimeout(fetchTimer);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("online", handleOnline);
      channelRef.current = null;
      supabase.removeChannel(channel);
    };
  }, [session.id, session.tournamentId, fetchLatestState]);

  // Server-authoritative countdown display (uses synced clock offset; zero DB polling)
  const activeDeadline = currentLot?.lotEndsAt ?? session.currentBidEndsAt ?? null;
  React.useEffect(() => {
    if (!currentLot || currentLot.status !== "bidding") {
      setSecondsLeft(null);
      return;
    }
    if (session.status === "paused") {
      setSecondsLeft(currentLot.pausedRemainingSeconds ?? null);
      return;
    }
    if (!activeDeadline) {
      setSecondsLeft(null);
      return;
    }

    const deadlineMs = new Date(activeDeadline).getTime();
    const update = () => {
      const syncedNow = Date.now() + clockOffsetMsRef.current;
      const diff = Math.ceil((deadlineMs - syncedNow) / 1000);
      setSecondsLeft(Math.max(0, diff));
    };
    update();
    const id = window.setInterval(update, 500);
    return () => window.clearInterval(id);
  }, [currentLot, session.status, activeDeadline]);

  const minNextBidPaise = React.useMemo(() => {
    if (!currentLot) return 0;
    if (currentLot.currentHighestBidPaise === null) return currentLot.basePricePaise;
    return currentLot.currentHighestBidPaise + session.fixedBidIncrementPaise;
  }, [currentLot, session.fixedBidIncrementPaise]);

  const runAction = async (
    key: string,
    fn: () => Promise<{ success: boolean; error?: string }>,
    okMsg: string
  ) => {
    setFeedback(null);
    setBusy(key);
    const res = await fn();
    setBusy(null);
    if (!res.success) {
      setFeedback({ type: "err", msg: res.error ?? "Action failed." });
      // Resync state immediately so rejected/stale bids see the latest authoritative bid
      void fetchLatestState();
      return;
    }
    setFeedback({ type: "ok", msg: okMsg });
    // Fetch fresh authoritative state & ping all connected peers immediately
    await fetchLatestState();
    channelRef.current?.send({
      type: "broadcast",
      event: "sync",
      payload: { sessionId: session.id, at: Date.now() },
    });
  };

  const handleCaptainBid = (amountPaise: number) => {
    if (!currentLot || !myCaptainTeam) return;
    runAction(
      `bid-${amountPaise}`,
      () =>
        placeLiveBidAction(session.id, {
          auctionPlayerId: currentLot.id,
          tournamentTeamId: myCaptainTeam.id,
          amountPaise,
          expectedSequence: currentLot.bidSequence,
        }),
      `Bid of ${formatINR(amountPaise)} accepted for ${myCaptainTeam.teamName}!`
    );
  };

  const allQueueLots = lots.filter((l) => l.status === "pending" || l.status === "unsold");
  const poolNames = React.useMemo(() => {
    const names = new Set<string>();
    for (const l of lots) {
      names.add(l.setName || "General");
    }
    return Array.from(names);
  }, [lots]);
  const queueLots = React.useMemo(
    () =>
      selectedPool === "__ALL__"
        ? allQueueLots
        : allQueueLots.filter((l) => (l.setName || "General") === selectedPool),
    [allQueueLots, selectedPool]
  );
  const resolvedLots = lots.filter((l) => l.status === "sold" || l.status === "withdrawn");

  const canCaptainBidNow =
    Boolean(myCaptainTeam) &&
    session.status === "live" &&
    currentLot?.status === "bidding" &&
    currentLot.currentHighestTeamId !== myCaptainTeam?.id &&
    (secondsLeft === null || secondsLeft > 0);

  return (
    <div className="space-y-6">
      {/* Live Status Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#0a1628] px-5 py-3.5 text-white">
        <div className="flex flex-wrap items-center gap-3">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
              realtimeStatus === "live"
                ? "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/40"
                : "bg-amber-500/20 text-amber-200 ring-1 ring-amber-400/40"
            }`}
          >
            <Radio className="h-3.5 w-3.5" />
            {realtimeStatus === "live" ? "REALTIME LIVE" : realtimeStatus.toUpperCase()}
          </span>
          <Badge className="bg-white/10 text-white ring-white/20 uppercase">
            {session.status}
          </Badge>
          <span className="text-xs text-slate-300">
            Increment: <strong className="text-emerald-300">{formatINR(session.fixedBidIncrementPaise)}</strong> ·
            Squad: {session.minSquadSize}–{session.maxSquadSize} · Timer: {session.timerSeconds}s
          </span>
        </div>

        {/* Admin Session Controls */}
        {isAdmin ? (
          <div className="flex flex-wrap items-center gap-2">
            {session.status === "draft" || session.status === "scheduled" ? (
              <Button
                size="sm"
                disabled={busy === "sess-start"}
                onClick={() =>
                  runAction("sess-start", () => controlAuctionSessionAction({ sessionId: session.id, action: "start" }), "Auction started!")
                }
              >
                <Play className="h-3.5 w-3.5" /> Start Auction
              </Button>
            ) : null}
            {session.status === "live" ? (
              <Button
                size="sm"
                variant="outline"
                disabled={busy === "sess-pause"}
                onClick={() =>
                  runAction("sess-pause", () => controlAuctionSessionAction({ sessionId: session.id, action: "pause" }), "Auction paused (timer preserved).")
                }
              >
                <Pause className="h-3.5 w-3.5" /> Pause
              </Button>
            ) : null}
            {session.status === "paused" ? (
              <Button
                size="sm"
                disabled={busy === "sess-resume"}
                onClick={() =>
                  runAction("sess-resume", () => controlAuctionSessionAction({ sessionId: session.id, action: "resume" }), "Auction resumed!")
                }
              >
                <Play className="h-3.5 w-3.5" /> Resume
              </Button>
            ) : null}
            {session.status === "live" || session.status === "paused" ? (
              <Button
                size="sm"
                variant="danger"
                disabled={busy === "sess-complete"}
                onClick={() =>
                  runAction("sess-complete", () => controlAuctionSessionAction({ sessionId: session.id, action: "complete" }), "Auction marked completed.")
                }
              >
                <Square className="h-3.5 w-3.5" /> Complete
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>

      {feedback ? (
        <div
          className={`flex items-start gap-2 rounded-lg border p-3 text-xs font-medium ${
            feedback.type === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : feedback.type === "info"
                ? "border-sky-200 bg-sky-50 text-sky-900"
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

      {/* Main Live Stage */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        {/* Current Lot + Bidding Pad */}
        <div className="space-y-4 xl:col-span-2">
          <Card className="overflow-hidden border-2 border-[#0a1628]/15">
            {currentLot ? (
              <>
                <div className="flex flex-col gap-5 bg-gradient-to-br from-[#0a1628] to-[#142a4a] p-6 text-white sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-4">
                    {currentLot.avatarUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={currentLot.avatarUrl}
                        alt={currentLot.fullName}
                        className="h-24 w-24 rounded-2xl object-cover ring-2 ring-emerald-400"
                      />
                    ) : (
                      <div className="flex h-24 w-24 items-center justify-center rounded-2xl bg-emerald-500/20 text-emerald-300 ring-2 ring-emerald-400/50">
                        <User className="h-12 w-12" />
                      </div>
                    )}
                    <div>
                      <p className="font-mono text-xs font-semibold text-emerald-400">
                        Lot #{currentLot.lotNumber} · {currentLot.setName} · {currentLot.playerCode}
                      </p>
                      <h2 className="mt-0.5 text-2xl font-bold tracking-tight">
                        {currentLot.fullName}
                      </h2>
                      <p className="mt-1 text-xs capitalize text-slate-300">
                        {currentLot.specialization.replaceAll("_", " ")} ·{" "}
                        {currentLot.battingStyle.replaceAll("_", " ")} ·{" "}
                        {currentLot.bowlingStyle.replaceAll("_", " ")}
                      </p>
                    </div>
                  </div>

                  {/* Server-Authoritative Timer */}
                  <div
                    className={`flex flex-col items-center justify-center rounded-xl px-5 py-3 text-center ring-1 ${
                      secondsLeft === 0 && session.status === "live" && currentLot.status === "bidding"
                        ? "bg-rose-500/20 ring-rose-400/50"
                        : secondsLeft !== null && secondsLeft < 10 && session.status === "live"
                          ? "bg-amber-500/20 ring-amber-400/50"
                          : "bg-white/10 ring-white/20"
                    }`}
                  >
                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-slate-300">
                      <Clock className="h-3 w-3" />
                      {session.status === "paused"
                        ? "Paused"
                        : secondsLeft === 0 && currentLot.status === "bidding"
                          ? "Expired"
                          : "Bid Timer"}
                    </span>
                    <span
                      className={`tabular-nums mt-0.5 text-3xl font-bold ${
                        secondsLeft === 0 && session.status === "live" && currentLot.status === "bidding"
                          ? "text-rose-300"
                          : secondsLeft !== null && secondsLeft < 10 && session.status === "live"
                            ? "text-amber-300"
                            : "text-emerald-300"
                      }`}
                    >
                      {secondsLeft !== null ? `${secondsLeft}s` : "—"}
                    </span>
                    {secondsLeft === 0 && session.status === "live" && currentLot.status === "bidding" ? (
                      <span className="mt-0.5 text-[10px] font-semibold text-rose-200">
                        Pending Settlement
                      </span>
                    ) : null}
                  </div>
                </div>

                <CardContent className="space-y-5 p-6">
                  {/* Price Strip */}
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <div className="rounded-xl bg-slate-50 p-4">
                      <p className="text-[11px] font-semibold uppercase text-slate-500">Base Price</p>
                      <p className="tabular-nums mt-1 text-xl font-bold text-slate-900">
                        {formatINR(currentLot.basePricePaise)}
                      </p>
                    </div>
                    <div className="rounded-xl bg-emerald-50 p-4 ring-1 ring-emerald-200">
                      <p className="text-[11px] font-semibold uppercase text-emerald-800">
                        Current Highest Bid
                      </p>
                      <p className="tabular-nums mt-1 text-2xl font-extrabold text-emerald-700">
                        {currentLot.currentHighestBidPaise !== null
                          ? formatINR(currentLot.currentHighestBidPaise)
                          : "No bids yet"}
                      </p>
                      {currentLot.currentHighestTeamName ? (
                        <p className="mt-0.5 text-xs font-semibold text-emerald-900">
                          {currentLot.currentHighestTeamCode} · {currentLot.currentHighestTeamName}
                        </p>
                      ) : null}
                    </div>
                    <div className="rounded-xl bg-[#0a1628]/5 p-4">
                      <p className="text-[11px] font-semibold uppercase text-slate-600">
                        Next Valid Bid
                      </p>
                      <p className="tabular-nums mt-1 text-xl font-bold text-[#0a1628]">
                        {formatINR(minNextBidPaise)}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Seq #{currentLot.bidSequence}
                      </p>
                    </div>
                  </div>

                  {/* Captain Bidding Controls (Mobile-friendly!) */}
                  {myCaptainTeam ? (
                    <div className="space-y-3 rounded-xl border-2 border-emerald-500/30 bg-emerald-50/40 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-bold text-[#0a1628]">
                          Captain Console · {myCaptainTeam.teamName} ({myCaptainTeam.shortCode})
                        </span>
                        <span className="tabular-nums font-medium text-emerald-800">
                          Remaining: <strong>{formatINR(myCaptainTeam.remainingPursePaise)}</strong> ·
                          Max Spendable: <strong>{formatINR(myCaptainTeam.maxSpendablePaise)}</strong>
                        </span>
                      </div>

                      {myCaptainTeam.requiredReservePaise > 0 ? (
                        <p className="text-[11px] text-amber-800">
                          Reserve locked for minimum squad completion:{" "}
                          <strong className="tabular-nums">
                            {formatINR(myCaptainTeam.requiredReservePaise)}
                          </strong>
                        </p>
                      ) : null}

                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                        <Button
                          size="lg"
                          className="sm:col-span-2 text-base font-bold"
                          disabled={!canCaptainBidNow || busy !== null}
                          onClick={() => handleCaptainBid(minNextBidPaise)}
                        >
                          {busy === `bid-${minNextBidPaise}` ? (
                            <Loader2 className="h-5 w-5 animate-spin" />
                          ) : (
                            <Gavel className="h-5 w-5" />
                          )}
                          Bid {formatINR(minNextBidPaise)}
                        </Button>
                        <Button
                          size="lg"
                          variant="navy"
                          disabled={!canCaptainBidNow || busy !== null}
                          onClick={() =>
                            handleCaptainBid(minNextBidPaise + session.fixedBidIncrementPaise)
                          }
                        >
                          +{formatINRCompact(session.fixedBidIncrementPaise)} Jump
                        </Button>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <input
                          value={customBidINR}
                          onChange={(e) => setCustomBidINR(e.target.value)}
                          placeholder="Custom bid in ₹"
                          className="h-9 flex-1 rounded-lg border border-slate-300 bg-white px-3 text-xs"
                        />
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={!canCaptainBidNow || !customBidINR || busy !== null}
                          onClick={() => {
                            try {
                              const paise = parseINRToPaise(customBidINR);
                              handleCaptainBid(paise);
                              setCustomBidINR("");
                            } catch (err) {
                              setFeedback({
                                type: "err",
                                msg: err instanceof Error ? err.message : "Invalid INR amount.",
                              });
                            }
                          }}
                        >
                          Submit Custom Bid
                        </Button>
                      </div>

                      {currentLot.currentHighestTeamId === myCaptainTeam.id ? (
                        <p className="text-xs font-semibold text-emerald-700">
                          ✓ Your team currently holds the highest bid!
                        </p>
                      ) : null}
                    </div>
                  ) : null}

                  {/* Admin Hammer Controls */}
                  {isAdmin ? (
                    <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                        Admin Lot Controls
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          disabled={
                            currentLot.status !== "bidding" ||
                            currentLot.currentHighestBidPaise === null ||
                            busy !== null
                          }
                          onClick={() =>
                            runAction(
                              "lot-sold",
                              () =>
                                finalizeLotAction({
                                  sessionId: session.id,
                                  auctionPlayerId: currentLot.id,
                                  resolution: "sold",
                                  reason: "Hammer down",
                                }),
                              `SOLD! ${currentLot.fullName} assigned and winning amount deducted from purse.`
                            )
                          }
                        >
                          <Trophy className="h-3.5 w-3.5" /> Mark SOLD
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy !== null}
                          onClick={() =>
                            runAction(
                              "lot-unsold",
                              () =>
                                finalizeLotAction({
                                  sessionId: session.id,
                                  auctionPlayerId: currentLot.id,
                                  resolution: "unsold",
                                  reason: "No winning bid",
                                }),
                              `${currentLot.fullName} marked UNSOLD.`
                            )
                          }
                        >
                          Mark UNSOLD
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          disabled={busy !== null}
                          onClick={() =>
                            runAction(
                              "lot-cancel",
                              () =>
                                finalizeLotAction({
                                  sessionId: session.id,
                                  auctionPlayerId: currentLot.id,
                                  resolution: "cancel",
                                  reason: "Lot cancelled by admin",
                                }),
                              `Lot cancelled / withdrawn.`
                            )
                          }
                        >
                          <Ban className="h-3.5 w-3.5" /> Cancel Lot
                        </Button>
                        <Button
                          size="sm"
                          variant="navy"
                          onClick={() => setShowManual((v) => !v)}
                        >
                          Manual Resolution
                        </Button>
                      </div>

                      {showManual ? (
                        <div className="grid grid-cols-1 gap-2 border-t border-slate-200 pt-3 sm:grid-cols-4">
                          <select
                            value={manualTeamId}
                            onChange={(e) => setManualTeamId(e.target.value)}
                            className="h-8 rounded border border-slate-300 bg-white px-2 text-xs"
                          >
                            {teams.map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.teamName}
                              </option>
                            ))}
                          </select>
                          <input
                            value={manualPriceINR}
                            onChange={(e) => setManualPriceINR(e.target.value)}
                            placeholder="Final ₹ price"
                            className="h-8 rounded border border-slate-300 bg-white px-2 text-xs"
                          />
                          <input
                            value={manualReason}
                            onChange={(e) => setManualReason(e.target.value)}
                            placeholder="Audit reason"
                            className="h-8 rounded border border-slate-300 bg-white px-2 text-xs"
                          />
                          <Button
                            size="sm"
                            onClick={() => {
                              try {
                                const pricePaise = parseINRToPaise(manualPriceINR);
                                runAction(
                                  "manual-sold",
                                  () =>
                                    finalizeLotAction({
                                      sessionId: session.id,
                                      auctionPlayerId: currentLot.id,
                                      resolution: "manual_sold",
                                      manualTeamId,
                                      manualPricePaise: pricePaise,
                                      reason: manualReason || "Manual admin resolution",
                                    }),
                                  "Manual sale committed to ledger & squad."
                                );
                                setShowManual(false);
                              } catch (err) {
                                setFeedback({
                                  type: "err",
                                  msg: err instanceof Error ? err.message : "Invalid INR price.",
                                });
                              }
                            }}
                          >
                            Commit Sale
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </CardContent>
              </>
            ) : (
              <CardContent className="flex flex-col items-center justify-center py-16 text-center">
                <Gavel className="mb-3 h-10 w-10 text-slate-300" />
                <h3 className="text-base font-bold text-slate-800">No Active Player on the Block</h3>
                <p className="mt-1 max-w-sm text-xs text-slate-500">
                  {isAdmin
                    ? "Start the auction and pick the next player from the queue below to open bidding."
                    : "Waiting for the administrator to put the next player on the auction block."}
                </p>
              </CardContent>
            )}
          </Card>

          {/* Up Next Queue + Resolved Lots */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Card>
              <CardHeader className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle>Up Next Queue ({queueLots.length})</CardTitle>
                    <CardDescription>Pending &amp; unsold lots ready for bidding</CardDescription>
                  </div>
                  {isAdmin && queueLots.length > 0 && session.status !== "completed" ? (
                    <Button
                      size="sm"
                      disabled={busy !== null}
                      onClick={() =>
                        runAction(
                          `start-pool-${selectedPool}`,
                          () =>
                            startAuctionPoolAction({
                              sessionId: session.id,
                              setName: selectedPool,
                            }),
                          selectedPool === "__ALL__"
                            ? "Started next player on the auction block!"
                            : `Started ${selectedPool} on the auction block!`
                        )
                      }
                    >
                      <Play className="h-3.5 w-3.5" />
                      {selectedPool === "__ALL__" ? "Start Next" : `Start ${selectedPool}`}
                    </Button>
                  ) : null}
                </div>
                {poolNames.length > 1 ? (
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSelectedPool("__ALL__")}
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ring-1 transition-colors ${
                        selectedPool === "__ALL__"
                          ? "bg-[#0a1628] text-white ring-[#0a1628]"
                          : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-50"
                      }`}
                    >
                      All ({allQueueLots.length})
                    </button>
                    {poolNames.map((name) => {
                      const count = allQueueLots.filter((l) => (l.setName || "General") === name).length;
                      return (
                        <button
                          key={name}
                          type="button"
                          onClick={() => setSelectedPool(name)}
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ring-1 transition-colors ${
                            selectedPool === name
                              ? "bg-emerald-600 text-white ring-emerald-700"
                              : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-50"
                          }`}
                        >
                          {name} ({count})
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </CardHeader>
              <CardContent className="max-h-72 space-y-2 overflow-y-auto">
                {queueLots.length === 0 ? (
                  <p className="text-xs text-slate-400">Queue empty.</p>
                ) : (
                  queueLots.map((lot: LiveLotDTO) => (
                    <div
                      key={lot.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-slate-900">
                          #{lot.lotNumber} {lot.fullName}{" "}
                          <span className="ml-1 rounded bg-slate-200/70 px-1.5 py-0.5 text-[9px] font-bold text-slate-700">
                            {lot.setName}
                          </span>
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {lot.specialization.replaceAll("_", " ")} · {formatINR(lot.basePricePaise)} ·{" "}
                          <span className="capitalize">{lot.status}</span>
                        </p>
                      </div>
                      {isAdmin ? (
                        <Button
                          size="sm"
                          disabled={session.status !== "live" || busy !== null}
                          onClick={() =>
                            runAction(
                              `open-${lot.id}`,
                              () =>
                                finalizeLotAction({
                                  sessionId: session.id,
                                  auctionPlayerId: lot.id,
                                  resolution: "start_bidding",
                                }),
                              `Opened bidding for ${lot.fullName}!`
                            )
                          }
                        >
                          Open
                        </Button>
                      ) : null}
                    </div>
                  ))
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Completed Lots ({resolvedLots.length})</CardTitle>
                <CardDescription>Sold &amp; withdrawn players (reopen reverses purse)</CardDescription>
              </CardHeader>
              <CardContent className="max-h-72 space-y-2 overflow-y-auto">
                {resolvedLots.length === 0 ? (
                  <p className="text-xs text-slate-400">No completed lots yet.</p>
                ) : (
                  resolvedLots.map((lot) => (
                    <div
                      key={lot.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-slate-900">{lot.fullName}</p>
                        <p className="text-[11px] text-slate-500">
                          {lot.status === "sold"
                            ? `SOLD to ${lot.currentHighestTeamCode ?? "Team"} · ${formatINR(lot.currentHighestBidPaise ?? 0)}`
                            : lot.status.toUpperCase()}
                        </p>
                      </div>
                      {isAdmin ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy !== null}
                          onClick={() =>
                            runAction(
                              `reopen-${lot.id}`,
                              () =>
                                finalizeLotAction({
                                  sessionId: session.id,
                                  auctionPlayerId: lot.id,
                                  resolution: "reopen",
                                  reason: "Admin reopened lot",
                                }),
                              `Reopened ${lot.fullName} (any prior sale reversed in ledger).`
                            )
                          }
                        >
                          <RotateCcw className="h-3 w-3" /> Reopen
                        </Button>
                      ) : null}
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>
        </div>

        {/* Right Column: Live Bid History + Team Purses + Events */}
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <History className="h-4 w-4 text-emerald-600" />
                Live Bid History
              </CardTitle>
              <CardDescription>Immutable sequence-numbered bids for current lot</CardDescription>
            </CardHeader>
            <CardContent className="max-h-64 space-y-2 overflow-y-auto">
              {bidsForCurrentLot.length === 0 ? (
                <p className="text-xs text-slate-400">No bids placed on current lot.</p>
              ) : (
                bidsForCurrentLot.map((b, i) => (
                  <div
                    key={b.id}
                    className={`flex items-center justify-between rounded-lg px-3 py-2 text-xs ${
                      i === 0 ? "bg-emerald-50 ring-1 ring-emerald-200" : "bg-slate-50"
                    }`}
                  >
                    <div>
                      <p className="font-semibold text-slate-900">
                        {b.teamCode} · {b.teamName}
                      </p>
                      <p className="text-[10px] text-slate-500">
                        Seq #{b.bidSequence} · {formatDateTime(b.serverReceivedAt)}
                      </p>
                    </div>
                    <span className="tabular-nums font-bold text-emerald-800">
                      {formatINR(b.amountPaise)}
                    </span>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Wallet className="h-4 w-4 text-emerald-600" />
                Team Purses &amp; Purchased Players
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {teams.map((t) => (
                <div key={t.id} className="rounded-lg border border-slate-100 bg-slate-50/70 p-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-900">
                      {t.shortCode} · {t.teamName}
                    </span>
                    <Badge variant="navy">
                      {t.squadCount}/{t.maxSquadSize}
                    </Badge>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-[11px]">
                    <span className="text-slate-500">Remaining Purse</span>
                    <span className="tabular-nums font-bold text-emerald-700">
                      {formatINR(t.remainingPursePaise)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-500">Max Spendable (after reserve)</span>
                    <span className="tabular-nums font-medium text-slate-800">
                      {formatINR(t.maxSpendablePaise)}
                    </span>
                  </div>
                  {t.purchasedPlayers.length > 0 ? (
                    <p className="mt-1.5 text-[10px] text-slate-500">
                      Squad: {t.purchasedPlayers.map((p) => p.fullName).join(", ")}
                    </p>
                  ) : null}
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Auction Event Timeline</CardTitle>
            </CardHeader>
            <CardContent className="max-h-56 space-y-2 overflow-y-auto">
              {events.length === 0 ? (
                <p className="text-xs text-slate-400">No events logged yet.</p>
              ) : (
                events.map((ev) => (
                  <div key={ev.id} className="border-l-2 border-emerald-500 pl-3 py-1 text-xs">
                    <p className="font-medium text-slate-800">{ev.summary}</p>
                    <p className="text-[10px] text-slate-400">{formatDateTime(ev.createdAt)}</p>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
