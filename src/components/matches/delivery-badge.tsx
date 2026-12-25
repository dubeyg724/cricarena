"use client";

import * as React from "react";
import type { DeliveryItemDTO } from "@/domain/repositories/scoring.repository";
import { DISMISSAL_LABELS } from "@/lib/cricket/rules";
import type { DismissalType } from "@/domain/types/database";
import { cn } from "@/lib/utils";

export function formatDeliveryChipLabel(d: DeliveryItemDTO): string {
  if (d.isWicket) {
    if (d.runsOffBat > 0) return `${d.runsOffBat}+W`;
    return "W";
  }
  const hasWide = d.extras.some((e) => e.type === "wide");
  const hasNoBall = d.extras.some((e) => e.type === "no_ball");
  const byeRuns = d.extras
    .filter((e) => e.type === "bye")
    .reduce((sum, e) => sum + e.runs, 0);
  const legByeRuns = d.extras
    .filter((e) => e.type === "leg_bye")
    .reduce((sum, e) => sum + e.runs, 0);

  if (hasWide) return d.totalRuns > 1 ? `Wd+${d.totalRuns - 1}` : "Wd";
  if (hasNoBall) return d.totalRuns > 1 ? `Nb+${d.totalRuns - 1}` : "Nb";
  if (byeRuns > 0) return `${byeRuns}B`;
  if (legByeRuns > 0) return `${legByeRuns}Lb`;
  return String(d.runsOffBat);
}

export function getDeliveryToneClass(d: DeliveryItemDTO): string {
  if (d.isVoided) return "bg-slate-100 text-slate-400 line-through ring-1 ring-slate-200";
  if (d.pendingSyncStatus === "FAILED") {
    return "bg-rose-100 text-rose-800 ring-2 ring-dashed ring-rose-500";
  }
  const pendingRing =
    d.pendingSyncStatus === "PENDING" || d.pendingSyncStatus === "SYNCING"
      ? " ring-2 ring-dashed ring-amber-400"
      : "";
  if (d.isWicket) return `bg-rose-600 text-white shadow-sm ring-1 ring-rose-700${pendingRing}`;
  if (d.runsOffBat === 6) return `bg-[#0a1628] text-emerald-300 shadow-sm ring-1 ring-emerald-500/40${pendingRing}`;
  if (d.runsOffBat === 4) return `bg-emerald-600 text-white shadow-sm ring-1 ring-emerald-700${pendingRing}`;
  const hasWide = d.extras.some((e) => e.type === "wide");
  const hasNoBall = d.extras.some((e) => e.type === "no_ball");
  if (hasWide || hasNoBall) return `bg-amber-100 text-amber-900 ring-1 ring-amber-300${pendingRing}`;
  if (d.extras.some((e) => e.type === "bye" || e.type === "leg_bye")) {
    return `bg-sky-100 text-sky-900 ring-1 ring-sky-200${pendingRing}`;
  }
  if (d.totalRuns === 0) return `bg-slate-100 text-slate-600 ring-1 ring-slate-200${pendingRing}`;
  return `bg-white text-slate-900 ring-1 ring-slate-300${pendingRing}`;
}

export function formatCommentaryHeadline(d: DeliveryItemDTO): string {
  if (d.commentary && !d.commentary.startsWith("Corrected:")) {
    return d.commentary;
  }
  const parts: string[] = [];
  if (d.isWicket) {
    const dt = d.dismissalType
      ? DISMISSAL_LABELS[d.dismissalType as DismissalType] ?? d.dismissalType.replaceAll("_", " ")
      : "Out";
    const who = d.dismissedName ? ` ${d.dismissedName}` : "";
    const fielder = d.fielderName ? ` (b/f ${d.fielderName})` : "";
    parts.push(`WICKET!${who} — ${dt}${fielder}`);
  } else if (d.runsOffBat === 6) {
    parts.push("SIX! Maximum over the boundary");
  } else if (d.runsOffBat === 4) {
    parts.push("FOUR! Cracked to the fence");
  } else if (d.extras.some((e) => e.type === "wide")) {
    const extra = Math.max(0, d.totalRuns - 1);
    parts.push(extra > 0 ? `Wide + ${extra} run${extra === 1 ? "" : "s"}` : "Wide ball");
  } else if (d.extras.some((e) => e.type === "no_ball")) {
    const extra = Math.max(0, d.totalRuns - 1);
    parts.push(
      extra > 0
        ? `No ball + ${extra} run${extra === 1 ? "" : "s"} (Free hit next)`
        : "No ball (Free hit next)"
    );
  } else if (d.extras.some((e) => e.type === "leg_bye")) {
    parts.push(`${d.totalRuns} leg bye${d.totalRuns === 1 ? "" : "s"}`);
  } else if (d.extras.some((e) => e.type === "bye")) {
    parts.push(`${d.totalRuns} bye${d.totalRuns === 1 ? "" : "s"}`);
  } else if (d.totalRuns === 0) {
    parts.push("No run");
  } else {
    parts.push(`${d.totalRuns} run${d.totalRuns === 1 ? "" : "s"}`);
  }

  if (d.commentary && d.commentary.startsWith("Corrected:")) {
    parts.push(`(${d.commentary})`);
  }
  return parts.join(" · ");
}

interface DeliveryBallPillProps {
  delivery: DeliveryItemDTO;
  size?: "sm" | "md";
  className?: string;
}

export function DeliveryBallPill({
  delivery,
  size = "md",
  className,
}: DeliveryBallPillProps) {
  const label = formatDeliveryChipLabel(delivery);
  const isWideLabel = label.length > 2;

  return (
    <span
      title={`${delivery.overNumber}.${delivery.ballInOver} — ${formatCommentaryHeadline(delivery)}`}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full font-mono font-bold tabular-nums",
        size === "sm"
          ? isWideLabel
            ? "h-7 min-w-7 px-2 text-[10px]"
            : "h-7 w-7 text-[11px]"
          : isWideLabel
            ? "h-9 min-w-9 px-2.5 text-[11px]"
            : "h-9 w-9 text-xs",
        getDeliveryToneClass(delivery),
        className
      )}
    >
      {label}
    </span>
  );
}
