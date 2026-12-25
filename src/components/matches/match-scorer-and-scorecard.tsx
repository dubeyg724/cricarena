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
import type { MatchFullScorecard } from "@/domain/repositories/scoring.repository";

type MatchTab = "overview" | "scoring" | "scorecard" | "commentary";

interface MatchScorerAndScorecardProps {
  data: MatchFullScorecard;
  canScore: boolean;
}

export function MatchScorerAndScorecard({ data, canScore }: MatchScorerAndScorecardProps) {
  const [matchState, setMatchState] = React.useState<MatchFullScorecard>(data);
  const [tab, setTab] = React.useState<MatchTab>(() => {
    const isCompleted = ["completed", "tied", "no_result", "abandoned"].includes(data.match.status);
    if (canScore && !isCompleted && (data.match.status === "live" || data.match.status === "super_over")) {
      return "scoring";
    }
    return "overview";
  });

  // Sync if server prop changes (e.g. route navigation to another match)
  React.useEffect(() => {
    setMatchState(data);
  }, [data]);

  const matchId = matchState.match.id;
  const fetchInFlightRef = React.useRef(false);
  const queuedRef = React.useRef(false);
  const channelRef = React.useRef<ReturnType<
    NonNullable<ReturnType<typeof createBrowserSupabaseClient>>["channel"]
  > | null>(null);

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
      setMatchState(next);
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
    const ch = channelRef.current;
    if (ch && next) {
      void ch.send({
        type: "broadcast",
        event: "match_sync",
        payload: { matchId, ts: Date.now() },
      });
    }
    return next;
  }, [matchId, refreshState]);

  // Scoped Realtime subscription for live spectators & multi-device scorers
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
        {
          event: "*",
          schema: "public",
          table: "matches",
          filter: `id=eq.${matchId}`,
        },
        () => {
          void refreshState();
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "match_innings",
          filter: `match_id=eq.${matchId}`,
        },
        () => {
          void refreshState();
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "deliveries",
          filter: `match_id=eq.${matchId}`,
        },
        () => {
          void refreshState();
        }
      )
      .subscribe();

    channelRef.current = ch;

    const onFocusOrOnline = () => {
      if (document.visibilityState === "visible") {
        void refreshState();
      }
    };
    window.addEventListener("online", onFocusOrOnline);
    document.addEventListener("visibilitychange", onFocusOrOnline);

    return () => {
      window.removeEventListener("online", onFocusOrOnline);
      document.removeEventListener("visibilitychange", onFocusOrOnline);
      channelRef.current = null;
      void supabase.removeChannel(ch);
    };
  }, [matchId, refreshState]);

  const activeInn =
    matchState.innings.find((i) => i.status === "in_progress") ??
    matchState.innings.find((i) => i.status === "not_started") ??
    matchState.innings[matchState.innings.length - 1] ??
    null;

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
              data={matchState}
              activeInn={activeInn}
              canScore={canScore}
              onNavigateTab={setTab}
            />
          ) : tab === "scoring" ? (
            <MatchScorerTab
              data={matchState}
              activeInn={activeInn}
              canScore={canScore}
              onRefreshState={refreshAndBroadcast}
              onNavigateTab={setTab}
            />
          ) : tab === "scorecard" ? (
            <MatchScorecardTab data={matchState} />
          ) : (
            <MatchCommentaryTab data={matchState} />
          )}
        </div>
      </div>
    </MotionConfig>
  );
}
