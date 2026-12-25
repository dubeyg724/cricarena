"use client";

import * as React from "react";
import { MotionConfig, motion } from "motion/react";
import {
  Activity,
  ClipboardList,
  LayoutGrid,
  MessageSquareText,
} from "lucide-react";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import { MatchOverviewTab } from "@/components/matches/match-overview-tab";
import { MatchScorerTab } from "@/components/matches/match-scorer-tab";
import { MatchScorecardTab } from "@/components/matches/match-scorecard-tab";
import { MatchCommentaryTab } from "@/components/matches/match-commentary-tab";
import type { ScoringOwnershipState } from "@/components/matches/sync-queue-sheet";
import type { MatchFullScorecard } from "@/domain/repositories/scoring.repository";
import {
  enqueueDeliveryRecord,
  generateClientEventId,
  getOrCreateDeviceId,
  getSyncMeta,
  listDeliveriesForMatch,
  loadMatchStateCache,
  reconcileAckedDeliveries,
  removeDeliveryRecord,
  saveMatchStateCache,
  updateDeliveryRecord,
  type DeliveryQueueRecord,
  type LocalDeliveryPayload,
} from "@/lib/scoring/local-db";
import { applyOptimisticDeliveries } from "@/lib/scoring/optimistic-reducer";
import {
  clearSyncTimer,
  processDeliveryQueue,
  type SyncTelemetry,
} from "@/lib/scoring/sync-engine";

type MatchTab = "overview" | "scoring" | "scorecard" | "commentary";

interface MatchScorerAndScorecardProps {
  data: MatchFullScorecard;
  canScore: boolean;
}

export function MatchScorerAndScorecard({ data, canScore }: MatchScorerAndScorecardProps) {
  const [confirmedState, setConfirmedState] = React.useState<MatchFullScorecard>(data);
  const [queue, setQueue] = React.useState<DeliveryQueueRecord[]>([]);
  const [isOnline, setIsOnline] = React.useState<boolean>(true);
  const [isSyncing, setIsSyncing] = React.useState<boolean>(false);
  const [deviceId, setDeviceId] = React.useState<string>("");
  const [ownership, setOwnership] = React.useState<ScoringOwnershipState | null>(null);
  const [takingControl, setTakingControl] = React.useState(false);
  const [telemetry, setTelemetry] = React.useState<SyncTelemetry>({
    lastTapToUiMs: null,
    lastTapToIdbMs: null,
    lastServerAckMs: null,
    lastQueueDrainMs: null,
    requestsPerDelivery: 1,
  });

  const [tab, setTab] = React.useState<MatchTab>(() => {
    const isCompleted = ["completed", "tied", "no_result", "abandoned"].includes(data.match.status);
    if (canScore && !isCompleted && (data.match.status === "live" || data.match.status === "super_over")) {
      return "scoring";
    }
    return "overview";
  });

  const matchId = confirmedState.match.id;
  const deviceIdRef = React.useRef<string>("");
  const localSeqRef = React.useRef<Record<string, number>>({});
  const fetchInFlightRef = React.useRef(false);
  const queuedRef = React.useRef(false);
  const channelRef = React.useRef<ReturnType<
    NonNullable<ReturnType<typeof createBrowserSupabaseClient>>["channel"]
  > | null>(null);

  // Sync SSR prop changes when navigating between matches
  React.useEffect(() => {
    setConfirmedState(data);
    if (typeof window !== "undefined") {
      void saveMatchStateCache(data).catch(() => undefined);
    }
  }, [data]);

  const broadcastConfirmed = React.useCallback(() => {
    const ch = channelRef.current;
    if (ch) {
      void ch.send({
        type: "broadcast",
        event: "match_sync",
        payload: { matchId, ts: Date.now() },
      });
    }
  }, [matchId]);

  const syncCallbacksRef = React.useRef({
    onQueueChange: (q: DeliveryQueueRecord[]) => setQueue(q),
    onServerConfirmed: (state: MatchFullScorecard) => {
      setConfirmedState(state);
      broadcastConfirmed();
    },
    onOwnershipLocked: (msg: string) => {
      setOwnership({
        acquired: false,
        ownerName: msg.replace(/^SCORING_LOCKED:\s*/i, "").split(" currently")[0] || "Another scorer",
        lockedByOther: true,
        expiresAt: null,
      });
    },
    onSyncingChange: (syncing: boolean) => setIsSyncing(syncing),
    onTelemetry: (patch: Partial<SyncTelemetry>) =>
      setTelemetry((prev) => ({ ...prev, ...patch })),
  });
  syncCallbacksRef.current.onServerConfirmed = (state: MatchFullScorecard) => {
    setConfirmedState(state);
    broadcastConfirmed();
  };

  const kickSync = React.useCallback(
    async (explicitDeviceId?: string) => {
      const devId = explicitDeviceId ?? deviceIdRef.current;
      if (!devId) return;
      await processDeliveryQueue(matchId, devId, syncCallbacksRef.current);
    },
    [matchId]
  );

  // Lightweight state refresher from server (reconciles acknowledged events automatically)
  const refreshState = React.useCallback(async (): Promise<MatchFullScorecard | null> => {
    if (fetchInFlightRef.current) {
      queuedRef.current = true;
      return null;
    }
    fetchInFlightRef.current = true;
    try {
      const res = await fetch(`/api/matches/${matchId}/state`, {
        cache: "no-store",
      });
      if (!res.ok) return null;
      const next = (await res.json()) as MatchFullScorecard;
      setConfirmedState(next);
      void saveMatchStateCache(next).catch(() => undefined);

      // Reconcile any deliveries already confirmed on server so they never replay
      const confirmedClientIds = new Set<string>();
      for (const inn of next.innings) {
        for (const d of inn.allDeliveries) {
          if (d.clientEventId) confirmedClientIds.add(d.clientEventId);
        }
      }
      if (confirmedClientIds.size > 0) {
        const removed = await reconcileAckedDeliveries(matchId, confirmedClientIds).catch(() => 0);
        if (removed > 0) {
          const remaining = await listDeliveriesForMatch(matchId).catch(() => []);
          setQueue(remaining);
        }
      }
      return next;
    } catch {
      return null;
    } finally {
      fetchInFlightRef.current = false;
      if (queuedRef.current) {
        queuedRef.current = false;
        void refreshState();
      }
    }
  }, [matchId]);

  const refreshAndBroadcast = React.useCallback(async (): Promise<MatchFullScorecard | null> => {
    const next = await refreshState();
    if (next) broadcastConfirmed();
    return next;
  }, [refreshState, broadcastConfirmed]);

  // Recover IndexedDB state, device ID, local sequence counters, and pending queue on mount
  React.useEffect(() => {
    let active = true;
    setIsOnline(typeof navigator !== "undefined" ? navigator.onLine : true);

    (async () => {
      try {
        const devId = await getOrCreateDeviceId();
        if (!active) return;
        deviceIdRef.current = devId;
        setDeviceId(devId);

        // If offline at mount, restore latest cached confirmed state
        if (typeof navigator !== "undefined" && !navigator.onLine) {
          const cached = await loadMatchStateCache(matchId);
          if (active && cached?.state) {
            setConfirmedState(cached.state);
          }
        }

        // Reconcile confirmed IDs already in SSR state
        const confirmedIds = new Set<string>();
        for (const inn of data.innings) {
          for (const d of inn.allDeliveries) {
            if (d.clientEventId) confirmedIds.add(d.clientEventId);
          }
          const savedSeq = (await getSyncMeta<number>(`seq:${inn.id}`)) ?? 0;
          localSeqRef.current[inn.id] = Math.max(localSeqRef.current[inn.id] ?? 0, savedSeq);
        }
        await reconcileAckedDeliveries(matchId, confirmedIds);

        const storedQueue = await listDeliveriesForMatch(matchId);
        if (!active) return;
        setQueue(storedQueue);

        // Keep local sequence ref ahead of every stored item
        for (const rec of storedQueue) {
          localSeqRef.current[rec.innings_id] = Math.max(
            localSeqRef.current[rec.innings_id] ?? 0,
            rec.local_sequence
          );
        }

        if (storedQueue.length > 0 && navigator.onLine) {
          void kickSync(devId);
        }
      } catch {
        // IndexedDB blocked (e.g. private browsing restrictions) — fallback safely
      }
    })();

    const handleOnline = () => {
      setIsOnline(true);
      void refreshState().then(() => kickSync());
    };
    const handleOffline = () => {
      setIsOnline(false);
    };
    const handleVisibility = () => {
      if (document.visibilityState === "visible" && navigator.onLine) {
        void refreshState().then(() => kickSync());
      }
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      active = false;
      clearSyncTimer(matchId);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [matchId, data.innings, kickSync, refreshState]);

  // Apply optimistic un-acked deliveries on top of confirmed server state (0ms across ALL tabs!)
  const optimistic = React.useMemo(
    () => applyOptimisticDeliveries(confirmedState, queue),
    [confirmedState, queue]
  );
  const displayState = optimistic.state;

  const activeInn =
    displayState.innings.find((i) => i.status === "in_progress") ??
    displayState.innings.find((i) => i.status === "not_started") ??
    displayState.innings[displayState.innings.length - 1] ??
    null;

  // Acquire single-writer ownership when scorer opens an active innings
  const acquireOwnership = React.useCallback(
    async (inningsId: string, forceTransfer = false) => {
      const devId = deviceIdRef.current;
      if (!devId || !canScore || (typeof navigator !== "undefined" && !navigator.onLine)) return;
      if (forceTransfer) setTakingControl(true);
      try {
        const res = await fetch(`/api/matches/${matchId}/ownership`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "acquire",
            matchInningsId: inningsId,
            deviceId: devId,
            forceTransfer,
          }),
        });
        if (!res.ok) return;
        const json = (await res.json()) as {
          ok?: boolean;
          acquired?: boolean;
          owner_name?: string;
          expires_at?: string;
        };
        if (json.ok) {
          setOwnership({
            acquired: Boolean(json.acquired),
            ownerName: json.owner_name ?? null,
            lockedByOther: json.acquired === false,
            expiresAt: json.expires_at ?? null,
          });
          if (forceTransfer && json.acquired) {
            // Reset lock-paused queue items back to PENDING and drain immediately
            const rows = await listDeliveriesForMatch(matchId);
            for (const r of rows) {
              if (r.sync_status === "FAILED" && !r.permanent_failure) {
                await updateDeliveryRecord(r.client_event_id, {
                  sync_status: "PENDING",
                  last_error: null,
                  next_retry_at: 0,
                });
              }
            }
            const refreshed = await listDeliveriesForMatch(matchId);
            setQueue(refreshed);
            void kickSync(devId);
          }
        }
      } catch {
        // Offline — allow local scoring safely
      } finally {
        if (forceTransfer) setTakingControl(false);
      }
    },
    [matchId, canScore, kickSync]
  );

  const activeInnId = activeInn?.id ?? null;
  const activeInnStatus = activeInn?.status ?? null;

  React.useEffect(() => {
    if (!canScore || !activeInnId || activeInnStatus === "completed" || !deviceId) return;
    void acquireOwnership(activeInnId, false);
  }, [canScore, activeInnId, activeInnStatus, deviceId, acquireOwnership]);

  // Scoped Realtime subscription for confirmed server events
  React.useEffect(() => {
    const supabase = createBrowserSupabaseClient();
    if (!supabase) return;

    const ch = supabase
      .channel(`match-centre-${matchId}`)
      .on("broadcast", { event: "match_sync" }, () => {
        void refreshState();
      })
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "matches", filter: `id=eq.${matchId}` },
        () => void refreshState()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "match_innings", filter: `match_id=eq.${matchId}` },
        () => void refreshState()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "deliveries", filter: `match_id=eq.${matchId}` },
        () => void refreshState()
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED" && navigator.onLine) {
          void kickSync();
        }
      });

    channelRef.current = ch;

    return () => {
      channelRef.current = null;
      void supabase.removeChannel(ch);
    };
  }, [matchId, refreshState, kickSync]);

  // Safety refresh for live match viewers (every 5s while tab is visible)
  // so viewers always stay in sync even if a Realtime event drops or 00019 isn't applied yet.
  const isLiveMatch =
    confirmedState.match.status === "live" ||
    confirmedState.match.status === "super_over" ||
    confirmedState.match.status === "innings_break";

  React.useEffect(() => {
    if (canScore || !isLiveMatch) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible" && navigator.onLine) {
        void refreshState();
      }
    }, 5000);
    return () => window.clearInterval(id);
  }, [canScore, isLiveMatch, refreshState]);

  // Also ensure active scorer drains any pending deliveries every 4s while online
  // (catches missed retry timers when mobile browsers throttle background timers)
  React.useEffect(() => {
    if (!canScore || !isOnline) return;
    const hasPending = queue.some((r) => r.sync_status === "PENDING" && !r.permanent_failure);
    if (!hasPending) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible" && navigator.onLine) {
        void kickSync();
      }
    }, 4000);
    return () => window.clearInterval(id);
  }, [canScore, isOnline, queue, kickSync]);

  // Instant optimistic enqueue (0ms UI update -> IndexedDB -> non-blocking background sync)
  const enqueueInstantDelivery = React.useCallback(
    async (inningsId: string, payload: LocalDeliveryPayload): Promise<DeliveryQueueRecord> => {
      const tapStart = performance.now();
      const clientEventId = generateClientEventId();
      const nextSeq = (localSeqRef.current[inningsId] ?? 0) + 1;
      localSeqRef.current[inningsId] = nextSeq;

      const record: DeliveryQueueRecord = {
        client_event_id: clientEventId,
        match_id: matchId,
        innings_id: inningsId,
        local_sequence: nextSeq,
        delivery_payload: payload,
        created_at: new Date().toISOString(),
        sync_status: "PENDING",
        retry_count: 0,
        last_error: null,
        next_retry_at: 0,
        permanent_failure: false,
        server_acknowledgement: null,
      };

      // 1. IMMEDIATE React UI update (before IndexedDB or network)
      setQueue((prev) => [...prev, record]);
      const tapToUiMs = Math.max(0, Math.round(performance.now() - tapStart));

      // 2. Persistent IndexedDB save
      const idbStart = performance.now();
      try {
        await enqueueDeliveryRecord(record);
      } catch {
        // Keep in memory queue even if IDB quota/privacy mode blocks writes
      }
      const tapToIdbMs = Math.max(0, Math.round(performance.now() - idbStart));
      setTelemetry((prev) => ({ ...prev, lastTapToUiMs: tapToUiMs, lastTapToIdbMs: tapToIdbMs }));

      // 3. Kick non-blocking background sync
      if (typeof navigator === "undefined" || navigator.onLine) {
        queueMicrotask(() => {
          void kickSync();
        });
      }

      return record;
    },
    [matchId, kickSync]
  );

  const cancelPendingLocalDelivery = React.useCallback(
    async (clientEventId: string) => {
      setQueue((prev) => prev.filter((r) => r.client_event_id !== clientEventId));
      await removeDeliveryRecord(clientEventId).catch(() => undefined);
    },
    []
  );

  const retrySingleItem = React.useCallback(
    async (clientEventId: string) => {
      await updateDeliveryRecord(clientEventId, {
        sync_status: "PENDING",
        permanent_failure: false,
        next_retry_at: 0,
        last_error: null,
      });
      setQueue(await listDeliveriesForMatch(matchId));
      void kickSync();
    },
    [matchId, kickSync]
  );

  const retryAllPending = React.useCallback(async () => {
    const rows = await listDeliveriesForMatch(matchId);
    for (const r of rows) {
      if (r.sync_status !== "SYNCED") {
        await updateDeliveryRecord(r.client_event_id, {
          sync_status: "PENDING",
          permanent_failure: false,
          next_retry_at: 0,
          last_error: null,
        });
      }
    }
    setQueue(await listDeliveriesForMatch(matchId));
    void kickSync();
  }, [matchId, kickSync]);

  const tabs: Array<{ key: MatchTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { key: "overview", label: "Overview", icon: LayoutGrid },
    { key: "scoring", label: "Scoring", icon: Activity },
    { key: "scorecard", label: "Scorecard", icon: ClipboardList },
    { key: "commentary", label: "Commentary", icon: MessageSquareText },
  ];

  return (
    <MotionConfig reducedMotion="user">
      <div className="mx-auto w-full max-w-4xl space-y-3 sm:space-y-4">
        {/* Compact Sticky Match Centre Navigation Tabs */}
        <div
          role="tablist"
          aria-label="Match Centre sections"
          className="grid grid-cols-4 gap-1 rounded-2xl border border-slate-200 bg-white p-1 shadow-sm"
        >
          {tabs.map((item) => {
            const active = tab === item.key;
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(item.key)}
                className={`relative flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[10px] font-bold transition-colors sm:flex-row sm:gap-1.5 sm:text-xs ${
                  active ? "text-white" : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                }`}
              >
                {active ? (
                  <motion.span
                    layoutId="match-centre-active-tab"
                    transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                    className="absolute inset-0 rounded-xl bg-[#0a1628] shadow-sm"
                  />
                ) : null}
                <Icon className={`relative z-10 h-4 w-4 shrink-0 ${active ? "text-emerald-400" : ""}`} />
                <span className="relative z-10 truncate">{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Active Tab View */}
        <div className="min-w-0">
          {tab === "overview" ? (
            <MatchOverviewTab
              data={displayState}
              activeInn={activeInn}
              canScore={canScore}
              onNavigateTab={setTab}
            />
          ) : tab === "scoring" ? (
            <MatchScorerTab
              data={displayState}
              activeInn={activeInn}
              canScore={canScore}
              onRefreshState={refreshAndBroadcast}
              onNavigateTab={setTab}
              queue={queue}
              isOnline={isOnline}
              isSyncing={isSyncing}
              telemetry={telemetry}
              ownership={ownership}
              takingControl={takingControl}
              onInstantScore={enqueueInstantDelivery}
              onCancelPending={cancelPendingLocalDelivery}
              onRetryAll={retryAllPending}
              onRetryItem={retrySingleItem}
              onTakeControl={() => {
                if (activeInn) void acquireOwnership(activeInn.id, true);
              }}
            />
          ) : tab === "scorecard" ? (
            <MatchScorecardTab data={displayState} />
          ) : (
            <MatchCommentaryTab data={displayState} />
          )}
        </div>
      </div>
    </MotionConfig>
  );
}
