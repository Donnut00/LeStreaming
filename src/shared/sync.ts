/**
 * Account sync contract shared by the desktop app (src/main/sync), the server (server/) and tests.
 * Every piece of user data is a record: (collection, key) -> JSON value. Records are small so two
 * devices editing different things never conflict. See docs/ARCHITECTURE-accounts.md.
 */

/**
 * Synced collections. Key format per collection:
 * - settings:      dotted field path of Settings, e.g. "subtitles.size" (one record per leaf field; arrays are leaves)
 * - addons:        addon id (value: InstalledAddon without secrets; manifestUrl stays a secret -> see secrets)
 * - watched:       videoId (movie: metaId)                 value: Watched
 * - progress:      videoId                                 value: Progress
 * - watchLater:    metaId                                  value: WatchLaterItem (has `order`)
 * - ratings:       rating id (videoId or metaId)           value: Rating
 * - history:       videoId                                 value: HistoryItem
 * - meta:          metaId                                  value: library meta snapshot used to show cards offline
 * - searchHistory: "list"                                  value: string[] (last 5)
 * Local caches (idAliases, skipintro, catalog caches) are NOT synced.
 */
export const SYNC_COLLECTIONS = [
  'settings',
  'addons',
  'watched',
  'progress',
  'watchLater',
  'ratings',
  'history',
  'meta',
  'searchHistory'
] as const
export type SyncCollection = (typeof SYNC_COLLECTIONS)[number]

/** A record as stored on the server. `value === null` with `deleted: true` is a tombstone. */
export interface SyncRecord {
  collection: SyncCollection
  key: string
  value: unknown
  deleted: boolean
  /** Server-assigned, globally increasing sequence number (cursor for pulls). */
  version: number
  /** Client wall-clock time (ms) of the edit that produced this value; used for last-write-wins. */
  clientUpdatedAt: number
  /** Server time (ms) when stored. */
  updatedAt: number
}

/** One queued local change (persisted in the desktop outbox until acknowledged). */
export interface PushOp {
  /** Random id; the server treats a repeated opId as already applied (idempotent retries). */
  opId: string
  collection: SyncCollection
  key: string
  /** null = delete (tombstone). */
  value: unknown | null
  /** Version of the record the client last saw (0 if never seen). */
  baseVersion: number
  clientUpdatedAt: number
}

/**
 * Conflict rule (same for every collection, field-level because records are fields/items):
 * the op with the higher clientUpdatedAt wins; ties -> server copy wins. The losing value is kept
 * server-side in a conflicts log for 30 days (never lost silently) and reported back.
 */
export type PushStatus = 'applied' | 'superseded' | 'duplicate'

export interface PushResult {
  opId: string
  status: PushStatus
  /** The record as it is on the server after this op (winner). */
  record: SyncRecord
}

export interface PushRequest {
  ops: PushOp[]
}
export interface PushResponse {
  results: PushResult[]
  cursor: number
}

export interface PullResponse {
  records: SyncRecord[]
  /** Pass back as ?since= on the next pull. */
  cursor: number
  /** True when more records are available (page size limit). */
  more: boolean
}

/** Secrets never travel inside records. Masked status for any client; plain values only to desktop sessions. */
export interface SecretMasked {
  name: string
  masked: string
  updatedAt: number
}

export type SyncPhase = 'local-only' | 'online' | 'offline' | 'syncing' | 'error'

/** Shown in the UI as a discreet indicator. */
export interface SyncStatus {
  phase: SyncPhase
  /** Queued local changes not yet acknowledged by the server. */
  pending: number
  lastSyncAt: number | null
  lastError?: string
}
