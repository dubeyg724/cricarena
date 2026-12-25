"use client";

import * as React from "react";
import { MessageSquareText } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import {
  DeliveryBallPill,
  formatCommentaryHeadline,
} from "@/components/matches/delivery-badge";
import type { MatchFullScorecard } from "@/domain/repositories/scoring.repository";

interface MatchCommentaryTabProps {
  data: MatchFullScorecard;
}

export function MatchCommentaryTab({ data }: MatchCommentaryTabProps) {
  const { innings } = data;
  const [selectedInningsId, setSelectedInningsId] = React.useState<string>(
    innings.find((i) => i.status === "in_progress")?.id ??
      innings[innings.length - 1]?.id ??
      ""
  );
  const [showVoided, setShowVoided] = React.useState(false);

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
        icon={MessageSquareText}
        title="No commentary yet"
        description="Ball-by-ball commentary appears here automatically as deliveries are scored."
      />
    );
  }
  const visibleDeliveries = active.allDeliveries.filter((d) =>
    showVoided ? true : !d.isVoided
  );
  const hasVoided = active.allDeliveries.some((d) => d.isVoided);

  return (
    <div className="space-y-4">
      {/* Controls Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-2 overflow-x-auto no-scrollbar">
          {innings.map((inn) => {
            const isSelected = inn.id === active.id;
            return (
              <button
                key={inn.id}
                type="button"
                onClick={() => setSelectedInningsId(inn.id)}
                className={`flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold transition-colors ${
                  isSelected
                    ? "bg-[#0a1628] text-white"
                    : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                <span>{inn.battingTeamCode}</span>
                <span className={`tabular-nums ${isSelected ? "text-emerald-300" : "text-slate-500"}`}>
                  {inn.totalRuns}/{inn.totalWickets}
                </span>
              </button>
            );
          })}
        </div>

        {hasVoided ? (
          <button
            type="button"
            onClick={() => setShowVoided((v) => !v)}
            className="min-h-[36px] rounded-lg border border-slate-200 bg-white px-3 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
          >
            {showVoided ? "Hide undone balls" : "Show undone balls"}
          </button>
        ) : null}
      </div>

      {visibleDeliveries.length === 0 ? (
        <EmptyState
          icon={MessageSquareText}
          title="Waiting for first ball"
          description={`Commentary for ${active.battingTeamName} will update live with every delivery.`}
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="divide-y divide-slate-100">
            {visibleDeliveries.map((d) => (
              <div
                key={d.id}
                className={`flex items-start gap-3 px-4 py-3.5 ${
                  d.isVoided
                    ? "bg-slate-50/70 opacity-65"
                    : d.isWicket
                      ? "bg-rose-50/50"
                      : d.runsOffBat === 4 || d.runsOffBat === 6
                        ? "bg-emerald-50/40"
                        : "bg-white"
                }`}
              >
                {/* Over.Ball + Circular Indicator */}
                <div className="flex w-12 shrink-0 flex-col items-center gap-1 pt-0.5">
                  <span className="tabular-nums font-mono text-[11px] font-bold text-slate-500">
                    {d.overNumber}.{d.ballInOver}
                  </span>
                  <DeliveryBallPill delivery={d} size="sm" />
                </div>

                {/* Commentary Body */}
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <p
                      className={`text-xs leading-snug sm:text-sm ${
                        d.isVoided
                          ? "line-through text-slate-500"
                          : d.isWicket
                            ? "font-bold text-rose-800"
                            : d.runsOffBat === 4 || d.runsOffBat === 6
                              ? "font-bold text-emerald-800"
                              : "font-semibold text-slate-900"
                      }`}
                    >
                      {formatCommentaryHeadline(d)}
                    </p>
                    {!d.isVoided ? (
                      <span className="tabular-nums shrink-0 rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-700">
                        {d.scoreAfterRuns}/{d.scoreAfterWickets}
                      </span>
                    ) : (
                      <span className="shrink-0 rounded-md bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                        Voided
                      </span>
                    )}
                  </div>

                  <p className="mt-1 text-[11px] text-slate-500">
                    <span className="font-medium text-slate-700">{d.bowlerName}</span> to{" "}
                    <span className="font-medium text-slate-700">{d.strikerName}</span>
                    {d.extrasSummary ? (
                      <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-800">
                        {d.extrasSummary}
                      </span>
                    ) : null}
                    {d.isFreeHit ? (
                      <span className="ml-1.5 rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold text-sky-800">
                        FREE HIT
                      </span>
                    ) : null}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
