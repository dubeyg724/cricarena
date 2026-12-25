/**
 * Native IndexedDB persistence layer for CricArena Instant Cricket Scoring.
 * Database: `cricket_scoring_local`
 * Stores:
 *   - match_state      (confirmed server MatchFullScorecard cache)
 *   - delivery_queue   (persistent FIFO delivery queue with client_event_id UUIDs)
 *   - sync_metadata    (device_id, sequence counters, timestamps, telemetry)
 *   - scoring_drafts   (draft UI selections across refreshes)
 *   - correction_queue (queued delivery corrections)
 */

import type { MatchFullScorecard } from "@/domain/repositories/scoring.repository";
import type { DismissalType, ExtraType } from "@/domain/types/database";

export type DeliverySyncStatus = "PENDING" | "SYNCING" | "SYNCED" | "FAILED";

export interface LocalDeliveryPayload {
  bowlerId: string;
  strikerId: string;
  nonStrikerId: string;
  runsOffBat: number;
  extras: Array<{ type: ExtraType; runs: number }>;
  dismissalType: DismissalType | null;
  dismissedPlayerId: string | null;
  fielderId: string | null;
  commentary?: string;
  isFreeHit: boolean;
  incomingBatterId?: string | null;
  replaceAsStriker?: boolean;
}

export interface ServerDeliveryAck {
  deliveryId: string;
  clientEventId: string;
  sequenceNo: number;
  overNumber: number;
  ballInOver: number;
  totalRuns: number;
  alreadyProcessed: boolean;
  acknowledgedAt: string;
}

export interface DeliveryQueueRecord {
  client_event_id: string;
  match_id: string;
  innings_id: string;
  local_sequence: number;
  delivery_payload: LocalDeliveryPayload;
  created_at: string;
  sync_status: DeliverySyncStatus;
  retry_count: number;
  last_error: string | null;
  next_retry_at: number;
  permanent_failure: boolean;
  server_acknowledgement: ServerDeliveryAck | null;
}

export interface MatchStateCacheRecord {
  matchId: string;
  state: MatchFullScorecard;
  updatedAt: string;
}

export interface SyncMetadataRecord {
  key: string;
  value: unknown;
  updatedAt: string;
}

export interface ScoringDraftRecord {
  inningsId: string;
  matchId: string;
  draft: Record<string, unknown>;
  updatedAt: string;
}

export interface CorrectionQueueRecord {
  client_event_id: string;
  match_id: string;
  delivery_id: string;
  payload: Record<string, unknown>;
  sync_status: DeliverySyncStatus;
  retry_count: number;
  last_error: string | null;
  created_at: string;
}

const DB_NAME = "cricket_scoring_local";
const DB_VERSION = 1;

export const STORES = {
  MATCH_STATE: "match_state",
  DELIVERY_QUEUE: "delivery_queue",
  SYNC_METADATA: "sync_metadata",
  SCORING_DRAFTS: "scoring_drafts",
  CORRECTION_QUEUE: "correction_queue",
} as const;

let dbPromise: Promise<IDBDatabase> | null = null;

function isBrowser(): boolean {
  return typeof window !== "undefined" && typeof indexedDB !== "undefined";
}

export function generateClientEventId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  // RFC4122 v4 fallback for older webviews
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (ch) => {
    const r = (Math.random() * 16) | 0;
    const v = ch === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function openScoringLocalDb(): Promise<IDBDatabase> {
  if (!isBrowser()) {
    return Promise.reject(new Error("IndexedDB is unavailable outside the browser."));
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = () => {
      const db = req.result;

      if (!db.objectStoreNames.contains(STORES.MATCH_STATE)) {
        db.createObjectStore(STORES.MATCH_STATE, { keyPath: "matchId" });
      }

      if (!db.objectStoreNames.contains(STORES.DELIVERY_QUEUE)) {
        const dq = db.createObjectStore(STORES.DELIVERY_QUEUE, { keyPath: "client_event_id" });
        dq.createIndex("by_match", "match_id", { unique: false });
        dq.createIndex("by_innings", "innings_id", { unique: false });
        dq.createIndex("by_status", "sync_status", { unique: false });
        dq.createIndex("by_innings_seq", ["innings_id", "local_sequence"], { unique: false });
      }

      if (!db.objectStoreNames.contains(STORES.SYNC_METADATA)) {
        db.createObjectStore(STORES.SYNC_METADATA, { keyPath: "key" });
      }

      if (!db.objectStoreNames.contains(STORES.SCORING_DRAFTS)) {
        db.createObjectStore(STORES.SCORING_DRAFTS, { keyPath: "inningsId" });
      }

      if (!db.objectStoreNames.contains(STORES.CORRECTION_QUEUE)) {
        const cq = db.createObjectStore(STORES.CORRECTION_QUEUE, { keyPath: "client_event_id" });
        cq.createIndex("by_match", "match_id", { unique: false });
      }
    };

    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };

    req.onerror = () => {
      dbPromise = null;
      reject(req.error ?? new Error("Failed to open IndexedDB."));
    };
  });

  return dbPromise;
}

function idbRequest<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB request failed."));
  });
}

function idbTxDone(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("IndexedDB transaction failed."));
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted."));
  });
}

/* -------------------------------------------------------------------------- */
/* Metadata & Device ID                                                       */
/* -------------------------------------------------------------------------- */

export async function getSyncMeta<T>(key: string): Promise<T | null> {
  if (!isBrowser()) return null;
  const db = await openScoringLocalDb();
  const tx = db.transaction(STORES.SYNC_METADATA, "readonly");
  const row = (await idbRequest(tx.objectStore(STORES.SYNC_METADATA).get(key))) as
    | SyncMetadataRecord
    | undefined;
  return row ? (row.value as T) : null;
}

export async function setSyncMeta(key: string, value: unknown): Promise<void> {
  if (!isBrowser()) return;
  const db = await openScoringLocalDb();
  const tx = db.transaction(STORES.SYNC_METADATA, "readwrite");
  tx.objectStore(STORES.SYNC_METADATA).put({
    key,
    value,
    updatedAt: new Date().toISOString(),
  } satisfies SyncMetadataRecord);
  await idbTxDone(tx);
}

let cachedDeviceId: string | null = null;
export async function getOrCreateDeviceId(): Promise<string> {
  if (cachedDeviceId) return cachedDeviceId;
  const existing = await getSyncMeta<string>("device_id");
  if (existing) {
    cachedDeviceId = existing;
    return existing;
  }
  const next = `dev-${generateClientEventId()}`;
  await setSyncMeta("device_id", next);
  cachedDeviceId = next;
  return next;
}

/* -------------------------------------------------------------------------- */
/* Match State Cache                                                          */
/* -------------------------------------------------------------------------- */

export async function saveMatchStateCache(state: MatchFullScorecard): Promise<void> {
  if (!isBrowser()) return;
  const db = await openScoringLocalDb();
  const tx = db.transaction(STORES.MATCH_STATE, "readwrite");
  tx.objectStore(STORES.MATCH_STATE).put({
    matchId: state.match.id,
    state,
    updatedAt: new Date().toISOString(),
  } satisfies MatchStateCacheRecord);
  await idbTxDone(tx);
}

export async function loadMatchStateCache(matchId: string): Promise<MatchStateCacheRecord | null> {
  if (!isBrowser()) return null;
  const db = await openScoringLocalDb();
  const tx = db.transaction(STORES.MATCH_STATE, "readonly");
  const row = (await idbRequest(tx.objectStore(STORES.MATCH_STATE).get(matchId))) as
    | MatchStateCacheRecord
    | undefined;
  return row ?? null;
}

/* -------------------------------------------------------------------------- */
/* Delivery Queue                                                             */
/* -------------------------------------------------------------------------- */

export async function getNextLocalSequence(inningsId: string): Promise<number> {
  const key = `seq:${inningsId}`;
  const current = (await getSyncMeta<number>(key)) ?? 0;
  const next = current + 1;
  await setSyncMeta(key, next);
  return next;
}

export async function enqueueDeliveryRecord(
  record: DeliveryQueueRecord
): Promise<DeliveryQueueRecord> {
  const db = await openScoringLocalDb();
  const tx = db.transaction([STORES.DELIVERY_QUEUE, STORES.SYNC_METADATA], "readwrite");
  tx.objectStore(STORES.DELIVERY_QUEUE).put(record);
  const seqKey = `seq:${record.innings_id}`;
  tx.objectStore(STORES.SYNC_METADATA).put({
    key: seqKey,
    value: record.local_sequence,
    updatedAt: new Date().toISOString(),
  } satisfies SyncMetadataRecord);
  await idbTxDone(tx);
  return record;
}

export async function updateDeliveryRecord(
  clientEventId: string,
  patch: Partial<DeliveryQueueRecord>
): Promise<DeliveryQueueRecord | null> {
  const db = await openScoringLocalDb();
  const tx = db.transaction(STORES.DELIVERY_QUEUE, "readwrite");
  const store = tx.objectStore(STORES.DELIVERY_QUEUE);
  const existing = (await idbRequest(store.get(clientEventId))) as
    | DeliveryQueueRecord
    | undefined;
  if (!existing) {
    await idbTxDone(tx);
    return null;
  }
  const updated: DeliveryQueueRecord = { ...existing, ...patch };
  store.put(updated);
  await idbTxDone(tx);
  return updated;
}

export async function removeDeliveryRecord(clientEventId: string): Promise<void> {
  const db = await openScoringLocalDb();
  const tx = db.transaction(STORES.DELIVERY_QUEUE, "readwrite");
  tx.objectStore(STORES.DELIVERY_QUEUE).delete(clientEventId);
  await idbTxDone(tx);
}

export async function listDeliveriesForMatch(matchId: string): Promise<DeliveryQueueRecord[]> {
  if (!isBrowser()) return [];
  const db = await openScoringLocalDb();
  const tx = db.transaction(STORES.DELIVERY_QUEUE, "readonly");
  const idx = tx.objectStore(STORES.DELIVERY_QUEUE).index("by_match");
  const rows = (await idbRequest(idx.getAll(matchId))) as DeliveryQueueRecord[];
  return rows.sort((a, b) => a.local_sequence - b.local_sequence);
}

export async function listUnackedDeliveriesForMatch(
  matchId: string
): Promise<DeliveryQueueRecord[]> {
  const all = await listDeliveriesForMatch(matchId);
  return all.filter((r) => r.sync_status !== "SYNCED");
}

/**
 * Reconciles confirmed server client_event_ids against local queue:
 * marks & removes items the server has already acknowledged so they are never replayed.
 */
export async function reconcileAckedDeliveries(
  matchId: string,
  confirmedClientEventIds: Set<string>
): Promise<number> {
  if (confirmedClientEventIds.size === 0 || !isBrowser()) return 0;
  const rows = await listDeliveriesForMatch(matchId);
  let removed = 0;
  const db = await openScoringLocalDb();
  const tx = db.transaction(STORES.DELIVERY_QUEUE, "readwrite");
  const store = tx.objectStore(STORES.DELIVERY_QUEUE);
  for (const r of rows) {
    if (r.sync_status === "SYNCED" || confirmedClientEventIds.has(r.client_event_id)) {
      store.delete(r.client_event_id);
      removed += 1;
    }
  }
  await idbTxDone(tx);
  return removed;
}
