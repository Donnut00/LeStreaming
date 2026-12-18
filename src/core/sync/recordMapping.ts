import type { SyncCollection } from '@shared/sync'
import {
  DEFAULT_SETTINGS,
  type HistoryItem,
  type InstalledAddon,
  type Progress,
  type Rating,
  type Settings,
  type WatchLaterItem
} from '@shared/types'
import type { LibraryData, Snapshot, StoredWatched } from '../library/domain'

export interface RecordEntry {
  collection: SyncCollection
  key: string
  value: unknown
}

export interface RecordDiffEntry {
  collection: SyncCollection
  key: string
  /** null indicates a deletion (tombstone), matching PushOp.value. */
  value: unknown | null
}

export interface IncomingRecord {
  collection: SyncCollection
  key: string
  value: unknown | null
  deleted?: boolean
}

export interface SyncState {
  settings: Settings
  addons: InstalledAddon[]
  library: LibraryData
}

export interface ApplyRecordsOptions {
  resolveAddonManifestUrl?: (addonId: string) => string | null | undefined
}

type SyncedWatchLater = WatchLaterItem & { order?: number }
type PublicAddon = Omit<InstalledAddon, 'manifestUrl'>

const BANNED_KEYS = new Set(['__proto__', 'constructor', 'prototype'])
const isSafeKey = (key: string): boolean => key.length > 0 && !BANNED_KEYS.has(key)
const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isTombstone = (rec: IncomingRecord): boolean => rec.deleted === true || rec.value === null
const watchLaterOrder = (item: SyncedWatchLater): number =>
  typeof item.order === 'number' && Number.isFinite(item.order) ? item.order : Number.MAX_SAFE_INTEGER
const compareIds = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)

type SettingsLeafKind = 'boolean' | 'number' | 'string' | 'string[]'

const OPTIONAL_SETTINGS_LEAVES: Record<string, SettingsLeafKind> = {
  'player.muted': 'boolean',
  'keys.traktClientId': 'string',
  'torrentio.limit': 'number',
  'torrentio.minseeders': 'number',
  'torrentio.sizefilter': 'string',
  'aiostreams.lastSyncedAt': 'number',
  'aiostreams.provisionedInstance': 'string',
  'aiostreams.addonId': 'string',
  'aiostreams.skippedPresets': 'string[]'
}

function defaultLeafAt(parts: readonly string[]): unknown {
  let node: unknown = DEFAULT_SETTINGS
  for (const part of parts) {
    if (!isPlainObject(node) || !Object.hasOwn(node, part)) return undefined
    node = node[part]
  }
  return node
}

function settingsLeafKind(key: string): SettingsLeafKind | null {
  const parts = key.split('.')
  if (!parts.length || !parts.every(isSafeKey)) return null
  if (key === 'downloadDir' || (parts[0] === 'aiostreams' && parts[1] === 'uuid')) return null
  if (parts.length === 3 && parts[0] === 'tutorials' && parts[1] === 'seen') return 'boolean'
  const optional = OPTIONAL_SETTINGS_LEAVES[key]
  if (optional) return optional
  const def = defaultLeafAt(parts)
  if (def === undefined || isPlainObject(def)) return null
  if (typeof def === 'boolean') return 'boolean'
  if (typeof def === 'number') return 'number'
  if (typeof def === 'string') return 'string'
  if (Array.isArray(def)) return 'string[]'
  return null
}

export function isValidSettingsRecord(key: string, value: unknown): boolean {
  const kind = settingsLeafKind(key)
  if (!kind) return false
  if (value === null) return true
  if (kind === 'boolean') return typeof value === 'boolean'
  if (kind === 'number') return typeof value === 'number' && Number.isFinite(value)
  if (kind === 'string') return typeof value === 'string'
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}

/**
 * Addon manifest URLs often embed private keys (e.g. AllDebrid key in Torrentio or uuid/token in AIOStreams),
 * so the `addons` sync collection strips `manifestUrl` completely. Each addon's `manifestUrl` is stored
 * separately in the encrypted secrets store under `addonManifestSecretName(addon.id)` and hydrated back on apply.
 */
export function addonManifestSecretName(addonId: string): string {
  return `addon:${addonId}:manifestUrl`
}

export function settingsToRecords(settings: Settings): RecordEntry[] {
  const out: RecordEntry[] = []
  const walk = (node: unknown, prefix: string): void => {
    if (node === undefined) return
    if (isPlainObject(node)) {
      for (const key of Object.keys(node)) {
        if (!isSafeKey(key)) continue
        // Never sync legacy plaintext aiostreams.uuid if present on raw objects.
        if ((!prefix && key === 'downloadDir') || (prefix === 'aiostreams' && key === 'uuid')) continue
        walk(node[key], prefix ? `${prefix}.${key}` : key)
      }
      return
    }
    if (prefix) out.push({ collection: 'settings', key: prefix, value: structuredClone(node) })
  }
  walk(settings, '')
  return out
}

export function applySettingsRecords(settings: Settings, records: readonly IncomingRecord[]): Settings {
  const next = structuredClone(settings) as unknown as Record<string, unknown>
  for (const rec of records) {
    if (rec.collection !== 'settings') continue
    const del = isTombstone(rec)
    if (!isValidSettingsRecord(rec.key, del ? null : rec.value)) continue
    const parts = rec.key.split('.')
    if (del) {
      const def = defaultLeafAt(parts)
      if (def !== undefined) {
        let cur: Record<string, unknown> = next
        for (let i = 0; i < parts.length - 1; i++) {
          const part = parts[i]
          if (!isPlainObject(cur[part])) cur[part] = {}
          cur = cur[part] as Record<string, unknown>
        }
        cur[parts[parts.length - 1]] = structuredClone(def)
      } else {
        let cur: Record<string, unknown> | undefined = next
        for (let i = 0; i < parts.length - 1; i++) {
          const child: unknown = cur[parts[i]]
          if (!isPlainObject(child)) { cur = undefined; break }
          cur = child
        }
        if (cur) delete cur[parts[parts.length - 1]]
      }
      continue
    }
    let cur: Record<string, unknown> = next
    for (let i = 0; i < parts.length - 1; i++) {
      const part = parts[i]
      if (!isPlainObject(cur[part])) cur[part] = {}
      cur = cur[part] as Record<string, unknown>
    }
    cur[parts[parts.length - 1]] = structuredClone(rec.value)
  }
  return next as unknown as Settings
}

export function addonsToRecords(addons: readonly InstalledAddon[]): RecordEntry[] {
  return addons.map((addon) => {
    const pub = structuredClone(addon) as Partial<InstalledAddon>
    delete pub.manifestUrl
    return { collection: 'addons', key: addon.id, value: pub }
  })
}

export function applyAddonsRecords(
  addons: readonly InstalledAddon[],
  records: readonly IncomingRecord[],
  resolveManifestUrl?: (addonId: string) => string | null | undefined
): InstalledAddon[] {
  const map = new Map(addons.map((a) => [a.id, structuredClone(a)]))
  for (const rec of records) {
    if (rec.collection !== 'addons' || !isSafeKey(rec.key)) continue
    if (isTombstone(rec)) {
      map.delete(rec.key)
      continue
    }
    if (!isPlainObject(rec.value)) continue
    const prev = map.get(rec.key)
    const pub = structuredClone(rec.value) as unknown as PublicAddon
    const manifestUrl = resolveManifestUrl?.(rec.key) ?? prev?.manifestUrl ?? ''
    map.set(rec.key, { ...pub, id: rec.key, manifestUrl })
  }
  return [...map.values()].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
}

export function libraryToRecords(library: LibraryData): RecordEntry[] {
  const out: RecordEntry[] = []
  for (const [id, entry] of Object.entries(library.watched)) {
    out.push({ collection: 'watched', key: id, value: structuredClone(entry) })
  }
  for (const [id, entry] of Object.entries(library.progress)) {
    out.push({ collection: 'progress', key: id, value: structuredClone(entry) })
  }
  library.watchLater.forEach((item, order) => {
    out.push({ collection: 'watchLater', key: item.id, value: { ...structuredClone(item), order } })
  })
  for (const [id, entry] of Object.entries(library.ratings)) {
    out.push({ collection: 'ratings', key: id, value: structuredClone(entry) })
  }
  for (const entry of library.history) {
    out.push({ collection: 'history', key: entry.videoId, value: structuredClone(entry) })
  }
  for (const [id, entry] of Object.entries(library.meta)) {
    out.push({ collection: 'meta', key: id, value: structuredClone(entry) })
  }
  return out
}

export function applyLibraryRecords(library: LibraryData, records: readonly IncomingRecord[]): LibraryData {
  const next: LibraryData = {
    ...library,
    watched: { ...library.watched },
    progress: { ...library.progress },
    ratings: { ...library.ratings },
    meta: { ...library.meta },
    watchLater: structuredClone(library.watchLater),
    history: structuredClone(library.history)
  }
  const watchLaterMap = new Map<string, SyncedWatchLater>(
    next.watchLater.map((item, order) => [item.id, { ...item, order }])
  )
  const historyMap = new Map<string, HistoryItem>(next.history.map((item) => [item.videoId, item]))
  let watchLaterChanged = false
  let historyChanged = false

  for (const rec of records) {
    if (!isSafeKey(rec.key)) continue
    const del = isTombstone(rec)
    switch (rec.collection) {
      case 'watched':
        if (del) delete next.watched[rec.key]
        else if (isPlainObject(rec.value)) next.watched[rec.key] = structuredClone(rec.value) as unknown as StoredWatched
        break
      case 'progress':
        if (del) delete next.progress[rec.key]
        else if (isPlainObject(rec.value)) next.progress[rec.key] = structuredClone(rec.value) as unknown as Progress
        break
      case 'ratings':
        if (del) delete next.ratings[rec.key]
        else if (isPlainObject(rec.value)) next.ratings[rec.key] = structuredClone(rec.value) as unknown as Rating
        break
      case 'meta':
        if (del) delete next.meta[rec.key]
        else if (isPlainObject(rec.value)) next.meta[rec.key] = structuredClone(rec.value) as unknown as Snapshot
        break
      case 'watchLater':
        watchLaterChanged = true
        if (del) watchLaterMap.delete(rec.key)
        else if (isPlainObject(rec.value)) watchLaterMap.set(rec.key, { ...structuredClone(rec.value), id: rec.key } as unknown as SyncedWatchLater)
        break
      case 'history':
        historyChanged = true
        if (del) historyMap.delete(rec.key)
        else if (isPlainObject(rec.value)) historyMap.set(rec.key, structuredClone(rec.value) as unknown as HistoryItem)
        break
    }
  }

  if (watchLaterChanged) {
    next.watchLater = [...watchLaterMap.values()]
      .sort((a, b) => watchLaterOrder(a) - watchLaterOrder(b) || compareIds(a.id, b.id))
      .map(({ order: _order, ...item }) => item)
  }
  if (historyChanged) {
    next.history = [...historyMap.values()]
      .sort((a, b) => a.watchedAt - b.watchedAt || a.videoId.localeCompare(b.videoId))
  }
  return next
}

export function toRecords(state: Partial<SyncState>): RecordEntry[] {
  const out: RecordEntry[] = []
  if (state.settings !== undefined) out.push(...settingsToRecords(state.settings))
  if (state.addons !== undefined) out.push(...addonsToRecords(state.addons))
  if (state.library !== undefined) out.push(...libraryToRecords(state.library))
  return out
}

export function applyRecords(
  state: SyncState,
  records: readonly IncomingRecord[],
  options?: ApplyRecordsOptions
): SyncState {
  return {
    settings: applySettingsRecords(state.settings, records),
    addons: applyAddonsRecords(state.addons, records, options?.resolveAddonManifestUrl),
    library: applyLibraryRecords(state.library, records)
  }
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => deepEqual(v, b[i]))
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const keysA = Object.keys(a).filter((k) => a[k] !== undefined)
    const keysB = Object.keys(b).filter((k) => b[k] !== undefined)
    return keysA.length === keysB.length && keysA.every((k) => Object.hasOwn(b, k) && deepEqual(a[k], b[k]))
  }
  return false
}

export function diffRecords(before: Partial<SyncState>, after: Partial<SyncState>): RecordDiffEntry[] {
  const recordId = (r: { collection: SyncCollection; key: string }): string => `${r.collection}\0${r.key}`
  const prev = new Map(toRecords(before).map((r) => [recordId(r), r]))
  const next = new Map(toRecords(after).map((r) => [recordId(r), r]))
  const diff: RecordDiffEntry[] = []
  for (const [id, rec] of next) {
    const old = prev.get(id)
    if (!old || !deepEqual(old.value, rec.value)) diff.push({ collection: rec.collection, key: rec.key, value: rec.value })
  }
  for (const [id, rec] of prev) {
    if (!next.has(id)) diff.push({ collection: rec.collection, key: rec.key, value: null })
  }
  return diff
}
