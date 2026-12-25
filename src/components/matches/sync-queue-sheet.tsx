"use client";

import * as React from "react";
import {
  AlertTriangle,
  CheckCircle2,
  CloudOff,
  Loader2,
  Lock,
  RefreshCw,
  Trash2,
  Wifi,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { BottomSheet } from "@/components/matches/bottom-sheet";
import type { DeliveryQueueRecord } from "@/lib/scoring/local-db";
import type { SyncTelemetry } from "@/lib/scoring/sync-engine";
import { DISMISSAL_LABELS } from "@/lib/cricket/rules";

export interface ScoringOwnershipState {
  acquired: boolean;
  ownerName: string | null;
  lockedByOther: boolean;
  expiresAt: string | null;
}

interface SyncQueueSheetProps {
  open: boolean;
  onClose: () => void;
  isOnline: boolean;
  isSyncing: boolean;
  queue: DeliveryQueueRecord[];
  telemetry: SyncTelemetry;
  ownership: ScoringOwnershipState | null;
  onRetryAll: () => void;
  onRetryItem: (clientEventId: string) => void;
  onRemoveItem: (clientEventId: string) => void;
  onTakeControl: () => void;
  takingControl: boolean;
}

export function SyncQueueSheet({
  open,
  onClose,
  isOnline,
  isSyncing,
  queue,
  telemetry,
  ownership,
  onRetryAll,
  onRetryItem,
  onRemoveItem,
  onTakeControl,
  takingControl,
}: SyncQueueSheetProps) {
  const unacked = queue.filter((r) => r.sync_status !== "SYNCED");
  const failedCount = unacked.filter((r) => r.sync_status === "FAILED").length;

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Sync Queue & Scoring Status"
      subtitle="Deliveries are saved in IndexedDB before background sync."
      maxWidthClass="sm:max-w-lg"
      footer={
        unacked.length > 0 ? (
          <div className="grid grid-cols-2 gap-2.5">
            <Button variant="outline" size="lg" className="h-11" onClick={onClose}>
              Close
            </Button>
            <Button
              size="lg"
              className="h-11 font-bold"
              disabled={!isOnline || isSyncing}
              onClick={onRetryAll}
            >
              {isSyncing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4" />
              )}
              {failedCount > 0 ? "Retry Failed & Sync" : "Sync Now"}
            </Button>
          </div>
        ) : (
          <Button variant="outline" size="lg" className="h-11 w-full" onClick={onClose}>
            Done
          </Button>
        )
      }
    >
      <div className="space-y-4">
        {/* Connection + Ownership Summary */}
        <div className="grid grid-cols-2 gap-2.5 text-xs">
          <div
            className={`flex items-center gap-2 rounded-xl border p-3 ${
              isOnline
                ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                : "border-amber-200 bg-amber-50 text-amber-900"
            }`}
          >
            {isOnline ? (
              <Wifi className="h-4 w-4 shrink-0 text-emerald-600" />
            ) : (
              <CloudOff className="h-4 w-4 shrink-0 text-amber-600" />
            )}
            <div>
              <p className="font-bold">{isOnline ? "Online" : "Offline Mode"}</p>
              <p className="text-[10px] opacity-80">
                {unacked.length === 0 ? "All synced" : `${unacked.length} queued locally`}
              </p>
            </div>
          </div>

          <div
            className={`flex items-center gap-2 rounded-xl border p-3 ${
              ownership?.lockedByOther
                ? "border-rose-200 bg-rose-50 text-rose-900"
                : "border-slate-200 bg-slate-50 text-slate-800"
            }`}
          >
            <Lock
              className={`h-4 w-4 shrink-0 ${
                ownership?.lockedByOther ? "text-rose-600" : "text-emerald-600"
              }`}
            />
            <div className="min-w-0">
              <p className="truncate font-bold">
                {ownership?.lockedByOther ? "Locked" : "Writer Active"}
              </p>
              <p className="truncate text-[10px] opacity-80">
                {ownership?.lockedByOther
                  ? ownership.ownerName ?? "Other device"
                  : "This device"}
              </p>
            </div>
          </div>
        </div>

        {ownership?.lockedByOther ? (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900">
            <span>
              <strong>{ownership.ownerName ?? "Another scorer"}</strong> currently holds scoring
              control.
            </span>
            <Button
              size="sm"
              variant="danger"
              disabled={takingControl || !isOnline}
              onClick={onTakeControl}
            >
              {takingControl ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              Take Control
            </Button>
          </div>
        ) : null}

        {/* Delivery Queue Items */}
        <div>
          <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Local Queue ({unacked.length})
          </p>
          {unacked.length === 0 ? (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs font-medium text-emerald-900">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              <span>All deliveries are confirmed by the server.</span>
            </div>
          ) : (
            <ul className="space-y-2">
              {unacked.map((rec) => {
                const p = rec.delivery_payload;
                const extrasLabel = p.extras
                  .map((e) => `${e.runs}${e.type === "wide" ? "wd" : e.type === "no_ball" ? "nb" : e.type === "leg_bye" ? "lb" : "b"}`)
                  .join("+");
                const isFailed = rec.sync_status === "FAILED";
                const isItemSyncing = rec.sync_status === "SYNCING";
                return (
                  <li
                    key={rec.client_event_id}
                    className={`rounded-xl border p-3 text-xs ${
                      isFailed
                        ? "border-rose-200 bg-rose-50/70"
                        : isItemSyncing
                          ? "border-sky-200 bg-sky-50/60"
                          : "border-amber-200 bg-amber-50/50"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-bold text-slate-900">
                          #{rec.local_sequence} · {p.runsOffBat} run{p.runsOffBat === 1 ? "" : "s"}
                          {extrasLabel ? ` + ${extrasLabel}` : ""}
                          {p.dismissalType
                            ? ` · WICKET (${DISMISSAL_LABELS[p.dismissalType]})`
                            : ""}
                        </p>
                        <p className="mt-0.5 font-mono text-[10px] text-slate-500">
                          ID: {rec.client_event_id.slice(0, 8)} · Retries: {rec.retry_count}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                          isFailed
                            ? "bg-rose-600 text-white"
                            : isItemSyncing
                              ? "bg-sky-600 text-white"
                              : "bg-amber-500 text-white"
                        }`}
                      >
                        {rec.sync_status}
                      </span>
                    </div>

                    {rec.last_error ? (
                      <p className="mt-1.5 flex items-start gap-1 text-[11px] font-medium text-rose-800">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>{rec.last_error}</span>
                      </p>
                    ) : null}

                    <div className="mt-2 flex items-center justify-end gap-1.5">
                      {isFailed ? (
                        <button
                          type="button"
                          onClick={() => onRetryItem(rec.client_event_id)}
                          className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-50"
                        >
                          <RefreshCw className="h-3 w-3" /> Retry
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => onRemoveItem(rec.client_event_id)}
                        className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
                      >
                        <Trash2 className="h-3 w-3" /> Cancel Ball
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Performance Telemetry */}
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Performance Metrics (Measured)
          </p>
          <div className="grid grid-cols-2 gap-2 text-[11px] sm:grid-cols-4">
            <div className="rounded-lg bg-white p-2 ring-1 ring-slate-200/70">
              <p className="text-[10px] text-slate-500">Tap → UI</p>
              <p className="tabular-nums font-bold text-emerald-700">
                {telemetry.lastTapToUiMs !== null ? `${telemetry.lastTapToUiMs} ms` : "—"}
              </p>
            </div>
            <div className="rounded-lg bg-white p-2 ring-1 ring-slate-200/70">
              <p className="text-[10px] text-slate-500">Tap → IDB</p>
              <p className="tabular-nums font-bold text-slate-900">
                {telemetry.lastTapToIdbMs !== null ? `${telemetry.lastTapToIdbMs} ms` : "—"}
              </p>
            </div>
            <div className="rounded-lg bg-white p-2 ring-1 ring-slate-200/70">
              <p className="text-[10px] text-slate-500">Server Ack</p>
              <p className="tabular-nums font-bold text-slate-900">
                {telemetry.lastServerAckMs !== null ? `${telemetry.lastServerAckMs} ms` : "—"}
              </p>
            </div>
            <div className="rounded-lg bg-white p-2 ring-1 ring-slate-200/70">
              <p className="text-[10px] text-slate-500">Req / Ball</p>
              <p className="tabular-nums font-bold text-slate-900">
                {telemetry.requestsPerDelivery}
              </p>
            </div>
          </div>
        </div>
      </div>
    </BottomSheet>
  );
}
