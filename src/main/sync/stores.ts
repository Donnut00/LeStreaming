import { join } from 'node:path'
import { DEFAULT_SETTINGS, type InstalledAddon, type Rating, type SecretKey, type Settings } from '@shared/types'
import { seeds } from '@core/addons/manifests'
import { TORRENTIO_ID } from '@core/torrentio/config'
import { blankLibrary, type LibraryData } from '@core/library/domain'
import { createJsonStore, type JsonStore } from '@core/store/jsonStore'
import { createSecretStore, maskSecret, type SecretCrypto, type SecretStore } from '@core/store/secrets'
import { createSettingsStore, deepMerge, type SettingsStore } from '@core/store/settings'
import type { SecretChange } from './outbox'
import {
  addonManifestSecretName,
  applyAddonsRecords,
  applyLibraryRecords,
  applySettingsRecords,
  diffRecords,
  toRecords,
  type IncomingRecord,
  type RecordDiffEntry,
  type RecordEntry
} from '@core/sync/recordMapping'
import type { SecretMasked } from '@shared/sync'

export const SECRET_KEYS: readonly SecretKey[] = [
  'debrid:alldebrid',
  'tmdb:apiKey',
  'trakt:clientSecret',
  'trakt:accessToken',
  'trakt:refreshToken',
  'aiostreams:encryptedPassword',
  'aiostreams:password',
  'aiostreams:uuid',
  'trakt:tokenExpiresAt'
] as const

const SEED_URLS = new Map(seeds.map((s) => [s.fallback.id, s.url]))
const ENC = 'enc:'
const isImdbId = (id: string): boolean => /^tt\d+$/.test(id)

export interface SyncedStoresOptions {
  userDataDir: string
  crypto: SecretCrypto
  debounceMs?: number
  shouldEnqueue(): boolean
  onLocalChange(diffs: RecordDiffEntry[], secrets?: SecretChange[]): void
}

export interface AppliedCollections {
  settings: boolean
  addons: boolean
  library: boolean
}

export interface SyncedStores {
  settings: SettingsStore
  secrets: SecretStore
  addonsStore: JsonStore<InstalledAddon[] | null>
  libraryStore: JsonStore<LibraryData>
  hasLocalUserData(): boolean
  snapshotRecords(): RecordEntry[]
  snapshotSecrets(): Record<string, string>
  listLocalSecretsMasked(): SecretMasked[]
  applyRemoteRecords(records: readonly IncomingRecord[], secrets?: ReadonlyMap<string, string | null>, replace?: boolean): Promise<AppliedCollections>
  flush(): Promise<void>
}

export function parseAddonManifestSecret(name: string): string | null {
  if (!name.startsWith('addon:') || !name.endsWith(':manifestUrl')) return null
  const id = name.slice('addon:'.length, -':manifestUrl'.length)
  return id || null
}

export function createSyncedStores(options: SyncedStoresOptions): SyncedStores {
  const { userDataDir, crypto, debounceMs, shouldEnqueue, onLocalChange } = options

  // --- Settings ---
  const rawSettingsStore = createJsonStore<Partial<Settings>>({
    filePath: join(userDataDir, 'settings.json'),
    schemaVersion: 1,
    defaults: DEFAULT_SETTINGS,
    debounceMs: debounceMs ?? 150
  })
  const innerSettings = createSettingsStore({
    filePath: join(userDataDir, 'settings.json'),
    debounceMs,
    store: rawSettingsStore
  })
  const settings: SettingsStore = {
    get: () => innerSettings.get(),
    update(patch) {
      if (shouldEnqueue()) {
        const before = innerSettings.get()
        onLocalChange(diffRecords({ settings: before }, { settings: deepMerge(before, patch) }))
      }
      return innerSettings.update(patch)
    },
    flush: () => innerSettings.flush(),
    peekLegacyAioUuid: () => innerSettings.peekLegacyAioUuid(),
    clearLegacyAioUuid: () => innerSettings.clearLegacyAioUuid(),
    consumeTorrentioMigrated: () => innerSettings.consumeTorrentioMigrated?.() ?? false
  }

  // --- Secrets ---
  const innerSecrets = createSecretStore({ filePath: join(userDataDir, 'secrets.json'), crypto })
  const secrets: SecretStore = {
    async set(key, value) {
      if (!crypto.isAvailable()) throw new Error('Archivio sicuro del sistema operativo non disponibile')
      if (shouldEnqueue()) onLocalChange([], [{ name: key, value: value.trim() || null }])
      return innerSecrets.set(key, value)
    },
    get: (key) => innerSecrets.get(key),
    has: (key) => innerSecrets.has(key),
    async clear(key) {
      if (shouldEnqueue()) onLocalChange([], [{ name: key, value: null }])
      await innerSecrets.clear(key)
    },
    flush: () => innerSecrets.flush()
  }

  // --- Addons ---
  let protect = crypto.isAvailable() ? crypto : undefined
  const lockedAddons = new Map<string, string>()
  const rawAddonsStore = createJsonStore<InstalledAddon[] | null>({
    filePath: join(userDataDir, 'addons.json'),
    defaults: null,
    schemaVersion: 2,
    debounceMs: debounceMs ?? 150,
    migrate: (raw) => (Array.isArray(raw) ? (raw as InstalledAddon[]) : null),
    encode: (addons) =>
      addons
        ? addons.map((a) => {
            if (!a.manifestUrl) {
              const cipher = lockedAddons.get(a.id)
              return cipher ? { ...a, manifestUrl: cipher } : a
            }
            if (!protect && crypto.isAvailable()) protect = crypto
            return protect ? { ...a, manifestUrl: ENC + protect.encrypt(a.manifestUrl) } : a
          })
        : addons,
    decode: (raw) =>
      !Array.isArray(raw)
        ? null
        : (raw as InstalledAddon[]).map((a) => {
            if (!a.manifestUrl) return a
            if (!a.manifestUrl.startsWith(ENC)) return a
            try {
              if (!protect) throw new Error('locked')
              return { ...a, manifestUrl: protect.decrypt(a.manifestUrl.slice(ENC.length)) }
            } catch {
              lockedAddons.set(a.id, a.manifestUrl)
              return { ...a, manifestUrl: '' }
            }
          })
  })

  const setAddons = (before: InstalledAddon[] | null, after: InstalledAddon[] | null): void => {
    if (shouldEnqueue()) {
      const prev = before ?? []
      const next = after ?? []
      const prevMap = new Map(prev.map((a) => [a.id, a.manifestUrl]))
      const nextMap = new Map(next.map((a) => [a.id, a.manifestUrl]))
      const changes: SecretChange[] = []
      for (const id of new Set([...prevMap.keys(), ...nextMap.keys()])) {
        const value = nextMap.get(id) || null
        if (value !== (prevMap.get(id) || null)) changes.push({ name: addonManifestSecretName(id), value })
      }
      onLocalChange(diffRecords({ addons: prev }, { addons: next }), changes)
    }
    rawAddonsStore.set(after)
  }

  const addonsStore: JsonStore<InstalledAddon[] | null> = {
    get: () => rawAddonsStore.get(),
    set: (data) => setAddons(rawAddonsStore.get(), data),
    update(updater) {
      const before = rawAddonsStore.get()
      setAddons(before, updater(structuredClone(before)))
      return rawAddonsStore.get()
    },
    flush: () => rawAddonsStore.flush()
  }

  // --- Library ---
  const rawLibraryStore = createJsonStore<LibraryData>({
    filePath: join(userDataDir, 'library.json'),
    schemaVersion: 1,
    defaults: blankLibrary(),
    debounceMs: debounceMs ?? 150,
    decode: (raw) => {
      const obj = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Partial<LibraryData>
      const ratings = Object.fromEntries(
        Object.entries(obj.ratings ?? {}).flatMap(([id, entry]) => {
          if (!entry || !Object.hasOwn(entry, 'stars')) return [[id, entry] as const]
          const { stars, ...rating } = entry as Rating & { stars: number }
          if (Number.isFinite(rating.score)) return [[id, rating] as const]
          if (Number.isInteger(stars) && stars >= 1 && stars <= 5) return [[id, { ...rating, score: stars * 2 }] as const]
          return []
        })
      )
      const idAliases =
        obj.idAliases && typeof obj.idAliases === 'object' && !Array.isArray(obj.idAliases)
          ? Object.fromEntries(
              Object.entries(obj.idAliases).filter(([k, v]) => typeof k === 'string' && typeof v === 'string' && isImdbId(v))
            )
          : {}
      return { ...blankLibrary(), ...obj, ratings, idAliases }
    }
  })

  const setLibrary = (before: LibraryData, after: LibraryData): void => {
    if (shouldEnqueue()) onLocalChange(diffRecords({ library: before }, { library: after }))
    rawLibraryStore.set(after)
  }

  const libraryStore: JsonStore<LibraryData> = {
    get: () => rawLibraryStore.get(),
    set: (data) => setLibrary(rawLibraryStore.get(), data),
    update(updater) {
      const before = rawLibraryStore.get()
      setLibrary(before, updater(structuredClone(before)))
      return rawLibraryStore.get()
    },
    flush: () => rawLibraryStore.flush()
  }

  return {
    settings,
    secrets,
    addonsStore,
    libraryStore,

    hasLocalUserData(): boolean {
      const lib = rawLibraryStore.get()
      if (
        Object.keys(lib.watched).length > 0 ||
        Object.keys(lib.progress).length > 0 ||
        lib.watchLater.length > 0 ||
        Object.keys(lib.ratings).length > 0 ||
        lib.history.length > 0 ||
        Object.keys(lib.meta).length > 0
      ) {
        return true
      }
      if (SECRET_KEYS.some((k) => innerSecrets.get(k) !== null)) return true
      const curSettings = innerSettings.get()
      const settingsDiff = diffRecords(
        { settings: { ...DEFAULT_SETTINGS, torrentioSeeded: curSettings.torrentioSeeded } },
        { settings: curSettings }
      )
      if (settingsDiff.length > 0) return true
      const addons = rawAddonsStore.get() ?? []
      const hasCustomAddon = addons.some(
        (a) => !SEED_URLS.has(a.id) && !(a.id === TORRENTIO_ID && curSettings.torrentioSeeded)
      )
      return hasCustomAddon
    },

    snapshotRecords(): RecordEntry[] {
      // Only upload settings that differ from defaults so untouched defaults do not clobber existing account settings.
      const settingsDiff = diffRecords({ settings: DEFAULT_SETTINGS }, { settings: innerSettings.get() })
        .filter((d) => d.value !== null)
        .map((d) => ({ collection: d.collection, key: d.key, value: d.value }))
      return [
        ...settingsDiff,
        ...toRecords({
          addons: rawAddonsStore.get() ?? [],
          library: rawLibraryStore.get()
        })
      ]
    },

    snapshotSecrets(): Record<string, string> {
      const out: Record<string, string> = {}
      for (const key of SECRET_KEYS) {
        const val = innerSecrets.get(key)
        if (val !== null) out[key] = val
      }
      for (const addon of rawAddonsStore.get() ?? []) {
        if (addon.manifestUrl) out[addonManifestSecretName(addon.id)] = addon.manifestUrl
      }
      return out
    },

    listLocalSecretsMasked(): SecretMasked[] {
      const out: SecretMasked[] = []
      for (const key of SECRET_KEYS) {
        const val = innerSecrets.get(key)
        if (val !== null) out.push({ name: key, masked: maskSecret(val), updatedAt: 0 })
      }
      for (const addon of rawAddonsStore.get() ?? []) {
        if (addon.manifestUrl) {
          out.push({ name: addonManifestSecretName(addon.id), masked: maskSecret(addon.manifestUrl), updatedAt: 0 })
        }
      }
      return out
    },

    async applyRemoteRecords(records, secretChanges, replace = false): Promise<AppliedCollections> {
      const changed: AppliedCollections = {
        settings: replace || records.some((r) => r.collection === 'settings'),
        addons: replace || records.some((r) => r.collection === 'addons'),
        library: replace || records.some((r) =>
          r.collection === 'watched' || r.collection === 'progress' || r.collection === 'watchLater' ||
          r.collection === 'ratings' || r.collection === 'history' || r.collection === 'meta')
      }
      const addonUrls = new Map<string, string>()
      for (const [name, url] of secretChanges ?? []) {
        const id = parseAddonManifestSecret(name)
        if (id) addonUrls.set(id, url ?? SEED_URLS.get(id) ?? '')
      }
      if (replace) lockedAddons.clear()
      const writes: Promise<unknown>[] = []
      // Raw setters apply the selected keys without going through the local journal.
      if (changed.settings) {
        const current = innerSettings.get()
        const next = applySettingsRecords(replace ? { ...DEFAULT_SETTINGS, downloadDir: current.downloadDir } : current, records)
        const legacy = replace ? null : innerSettings.peekLegacyAioUuid()
        rawSettingsStore.set(legacy === null ? next : { ...next, aiostreams: { ...next.aiostreams, uuid: legacy } } as Partial<Settings>)
        writes.push(rawSettingsStore.flush())
      }
      if (changed.addons || addonUrls.size) {
        const current = replace ? [] : rawAddonsStore.get() ?? []
        const existingIds = new Set(current.map((addon) => addon.id))
        const next = applyAddonsRecords(current, records, (id) => addonUrls.get(id) ?? (existingIds.has(id) ? undefined : SEED_URLS.get(id)))
          .map((addon) => {
            const url = addonUrls.get(addon.id)
            if (url === undefined || url === addon.manifestUrl) return addon
            changed.addons = true
            return { ...addon, manifestUrl: url }
          })
        for (const id of addonUrls.keys()) lockedAddons.delete(id)
        if (changed.addons) {
          rawAddonsStore.set(next)
          writes.push(rawAddonsStore.flush())
        }
      }
      if (changed.library) {
        rawLibraryStore.set(applyLibraryRecords(replace ? blankLibrary() : rawLibraryStore.get(), records))
        writes.push(rawLibraryStore.flush())
      }
      for (const key of SECRET_KEYS) {
        if (!replace && !secretChanges?.has(key)) continue
        const value = secretChanges?.get(key)
        if (!value) writes.push(innerSecrets.clear(key))
        else if (replace || value !== innerSecrets.get(key)) writes.push(innerSecrets.set(key, value))
      }
      await Promise.all(writes)
      return changed
    },

    async flush(): Promise<void> {
      await Promise.all([rawSettingsStore.flush(), rawAddonsStore.flush(), rawLibraryStore.flush(), innerSecrets.flush()])
    }
  }
}
