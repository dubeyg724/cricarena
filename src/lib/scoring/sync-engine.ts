/**
 * Dedicated Background Synchronization Engine for Instant Cricket Scoring.
 * - Strict FIFO single-delivery-at-a-time processing per match.
 * - Exponential backoff for temporary network/timeout/5xx errors.
 * - Immediate stop (no infinite retries) on permanent cricket law / validation errors.
 * - Ownership lock detection pauses queue safely until user takes control.
 * - Lightweight performance telemetry (tap->UI, tap->IDB, server ack ms).
 */

import type { MatchFullScorecard } from "@/domain/repositories/scoring.repository";
import {
  listDeliveriesForMatch,
  removeDeliveryRecord,
  saveMatchStateCache,
  updateDeliveryRecord,
  type DeliveryQueueRecord,
  type ServerDeliveryAck,
} from "@/lib/scoring/local-db";

export interface SyncTelemetry {
  lastTapToUiMs: number | null;
  lastTapToIdbMs: number | null;
  lastServerAckMs: number | null;
  lastQueueDrainMs: number | null;
  requestsPerDelivery: number;
}

export interface SyncCallbacks {
  onQueueChange: (queue: DeliveryQueueRecord[]) => void;
  onServerConfirmed: (state: MatchFullScorecard, ack: ServerDeliveryAck) => void;
  onOwnershipLocked: (message: string) => void;
  onSyncingChange: (syncing: boolean) => void;
  onTelemetry?: (patch: Partial<SyncTelemetry>) => void;
}

const MAX_BACKOFF_MS = 30_000;
const BASE_BACKOFF_MS = 1_000;

export function computeBackoffMs(retryCount: number): number {
  const exp = Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * 2 ** Math.min(retryCount, 5));
  const jitter = Math.floor(Math.random() * 250);
  return exp + jitter;
}

interface SyncResponse {
  ok: boolean;
  acknowledgement?: ServerDeliveryAck;
  state?: MatchFullScorecard | null;
  error?: string;
  permanent?: boolean;
  code?: string;
}

const activeProcessors = new Map<string, boolean>();
const retryTimers = new Map<string, number>();

export function clearSyncTimer(matchId: string): void {
  const existing = retryTimers.get(matchId);
  if (existing !== undefined && typeof window !== "undefined") {
    window.clearTimeout(existing);
    retryTimers.delete(matchId);
  }
}

export async function processDeliveryQueue(
  matchId: string,
  deviceId: string,
  callbacks: SyncCallbacks
): Promise<void> {
  if (typeof window === "undefined") return;
  if (activeProcessors.get(matchId)) return;
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    const current = await listDeliveriesForMatch(matchId);
    callbacks.onQueueChange(current);
    return;
  }

  activeProcessors.set(matchId, true);
  clearSyncTimer(matchId);
  callbacks.onSyncingChange(true);
  const drainStart = performance.now();
  let processedAny = false;

  try {
    while (true) {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        break;
      }

      const queue = await listDeliveriesForMatch(matchId);
      callbacks.onQueueChange(queue);

      // Strict FIFO order: find earliest un-acked item that is not permanently failed
      const next = queue.find(
        (r) => r.sync_status !== "SYNCED" && !r.permanent_failure
      );
      if (!next) break;

      const now = Date.now();
      if (next.next_retry_at > now) {
        const waitMs = Math.max(250, next.next_retry_at - now);
        const timer = window.setTimeout(() => {
          retryTimers.delete(matchId);
          void processDeliveryQueue(matchId, deviceId, callbacks);
        }, waitMs);
        retryTimers.set(matchId, timer);
        break;
      }

      await updateDeliveryRecord(next.client_event_id, {
        sync_status: "SYNCING",
        last_error: null,
      });
      callbacks.onQueueChange(await listDeliveriesForMatch(matchId));

      const reqStart = performance.now();
      let response: Response;
      try {
        response = await fetch(`/api/matches/${matchId}/deliveries`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            matchId: next.match_id,
            matchInningsId: next.innings_id,
            clientEventId: next.client_event_id,
            deviceId,
            ...next.delivery_payload,
          }),
        });
      } catch (networkErr) {
        const retries = next.retry_count + 1;
        await updateDeliveryRecord(next.client_event_id, {
          sync_status: "PENDING",
          retry_count: retries,
          last_error:
            networkErr instanceof Error ? networkErr.message : "Network unavailable",
          next_retry_at: Date.now() + computeBackoffMs(retries),
          permanent_failure: false,
        });
        callbacks.onQueueChange(await listDeliveriesForMatch(matchId));
        const timer = window.setTimeout(() => {
          retryTimers.delete(matchId);
          void processDeliveryQueue(matchId, deviceId, callbacks);
        }, computeBackoffMs(retries));
        retryTimers.set(matchId, timer);
        break;
      }

      let data: SyncResponse;
      try {
        data = (await response.json()) as SyncResponse;
      } catch {
        const retries = next.retry_count + 1;
        await updateDeliveryRecord(next.client_event_id, {
          sync_status: "PENDING",
          retry_count: retries,
          last_error: `Unexpected server response (${response.status})`,
          next_retry_at: Date.now() + computeBackoffMs(retries),
          permanent_failure: false,
        });
        callbacks.onQueueChange(await listDeliveriesForMatch(matchId));
        break;
      }

      const ackMs = Math.round(performance.now() - reqStart);

      if (response.ok && data.ok && data.acknowledgement) {
        processedAny = true;
        callbacks.onTelemetry?.({ lastServerAckMs: ackMs, requestsPerDelivery: 1 });

        // Mark synced then remove cleanly after persisting confirmed state cache
        await updateDeliveryRecord(next.client_event_id, {
          sync_status: "SYNCED",
          server_acknowledgement: data.acknowledgement,
          last_error: null,
        });
        if (data.state) {
          await saveMatchStateCache(data.state);
          callbacks.onServerConfirmed(data.state, data.acknowledgement);
        }
        await removeDeliveryRecord(next.client_event_id);
        callbacks.onQueueChange(await listDeliveriesForMatch(matchId));
        continue;
      }

      // Ownership conflict: pause queue cleanly and notify UI to transfer control
      if (response.status === 409 || data.code === "SCORING_LOCKED") {
        const msg =
          data.error ?? "Another device currently holds scoring control for this innings.";
        await updateDeliveryRecord(next.client_event_id, {
          sync_status: "FAILED",
          last_error: msg,
          permanent_failure: false,
          next_retry_at: Date.now() + 60_000,
        });
        callbacks.onQueueChange(await listDeliveriesForMatch(matchId));
        callbacks.onOwnershipLocked(msg);
        break;
      }

      // Permanent validation / cricket law error: do NOT retry forever; retain for review
      if (data.permanent || (response.status >= 400 && response.status < 500 && response.status !== 408 && response.status !== 429)) {
        await updateDeliveryRecord(next.client_event_id, {
          sync_status: "FAILED",
          last_error: data.error ?? "Rejected by server validation.",
          permanent_failure: true,
        });
        callbacks.onQueueChange(await listDeliveriesForMatch(matchId));
        // Stop strict FIFO queue behind a failed ball so ordering stays consistent
        break;
      }

      // Transient server error -> exponential backoff
      const retries = next.retry_count + 1;
      const delay = computeBackoffMs(retries);
      await updateDeliveryRecord(next.client_event_id, {
        sync_status: "PENDING",
        retry_count: retries,
        last_error: data.error ?? "Temporary server error; retrying shortly.",
        next_retry_at: Date.now() + delay,
        permanent_failure: false,
      });
      callbacks.onQueueChange(await listDeliveriesForMatch(matchId));
      const timer = window.setTimeout(() => {
        retryTimers.delete(matchId);
        void processDeliveryQueue(matchId, deviceId, callbacks);
      }, delay);
      retryTimers.set(matchId, timer);
      break;
    }

    if (processedAny) {
      callbacks.onTelemetry?.({ lastQueueDrainMs: Math.round(performance.now() - drainStart) });
    }
  } finally {
    activeProcessors.set(matchId, false);
    callbacks.onSyncingChange(false);
  }
}
