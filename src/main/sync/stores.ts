import { join } from 'node:path'
import { DEFAULT_SETTINGS, type InstalledAddon, type Rating, type SecretKey, type Settings } from '@shared/types'
import { seeds } from '@core/addons/manifests'
import { TORRENTIO_ID } from '@core/torrentio/config'
import { blankLibrary, type LibraryData } from '@core/library/domain'
import { createJsonStore, type JsonStore } from '@core/store/jsonStore'
import { createSecretStore, maskSecret, type SecretCrypto, type SecretStore } from '@core/store/secrets'
import { createSettingsStore, type SettingsStore } from '@core/store/settings'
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

const SECRET_KEY_SET = new Set<string>(SECRET_KEYS)
const DEFAULT_SEED_IDS = new Set(seeds.map((s) => s.fallback.id))
const ENC = 'enc:'
const isImdbId = (id: string): boolean => /^tt\d+$/.test(id)

export interface SyncedStoresOptions {
  userDataDir: string
  crypto: SecretCrypto
  debounceMs?: number
  shouldEnqueue(): boolean
  onRecordDiffs(diffs: RecordDiffEntry[]): void
  onSecretChange(name: string, action: 'put' | 'delete', plainValue?: string): void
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
  applyRemoteRecords(records: readonly IncomingRecord[], remoteSecrets?: Record<string, string>): Promise<AppliedCollections>
  applyRemoteSecrets(plain: Record<string, string>): Promise<boolean>
  resetToDefaults(): Promise<void>
  flush(): Promise<void>
}

function parseAddonManifestSecret(name: string): string | null {
  if (!name.startsWith('addon:') || !name.endsWith(':manifestUrl')) return null
  const id = name.slice('addon:'.length, -':manifestUrl'.length)
  return id || null
}

export function createSyncedStores(options: SyncedStoresOptions): SyncedStores {
  const { userDataDir, crypto, debounceMs, shouldEnqueue, onRecordDiffs, onSecretChange } = options
  let applyingRemote = false
  const remoteAddonManifests = new Map<string, string>()

  const withRemoteGuard = async <T>(fn: () => Promise<T> | T): Promise<T> => {
    applyingRemote = true
    try {
      return await fn()
    } finally {
      applyingRemote = false
    }
  }

  const canEnqueue = (): boolean => !applyingRemote && shouldEnqueue()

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
      const before = innerSettings.get()
      const after = innerSettings.update(patch)
      if (canEnqueue()) {
        const diffs = diffRecords({ settings: before }, { settings: after })
        if (diffs.length) onRecordDiffs(diffs)
      }
      return after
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
      const status = await innerSecrets.set(key, value)
      if (canEnqueue()) {
        const trimmed = value.trim()
        if (trimmed) onSecretChange(key, 'put', trimmed)
        else onSecretChange(key, 'delete')
      }
      return status
    },
    get: (key) => innerSecrets.get(key),
    has: (key) => innerSecrets.has(key),
    async clear(key) {
      await innerSecrets.clear(key)
      if (canEnqueue()) onSecretChange(key, 'delete')
    },
    flush: () => innerSecrets.flush()
  }

  // --- Addons ---
  const protect = crypto.isAvailable() ? crypto : undefined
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

  const emitAddonDiffs = (before: InstalledAddon[] | null, after: InstalledAddon[] | null): void => {
    if (!canEnqueue()) return
    const prev = before ?? []
    const next = after ?? []
    const diffs = diffRecords({ addons: prev }, { addons: next })
    if (diffs.length) onRecordDiffs(diffs)
    const prevMap = new Map(prev.map((a) => [a.id, a.manifestUrl]))
    const nextMap = new Map(next.map((a) => [a.id, a.manifestUrl]))
    for (const [id, url] of nextMap) {
      if (url && url !== prevMap.get(id)) {
        onSecretChange(addonManifestSecretName(id), 'put', url)
      } else if (!url && prevMap.get(id)) {
        onSecretChange(addonManifestSecretName(id), 'delete')
      }
    }
    for (const [id, url] of prevMap) {
      if (!nextMap.has(id) && url) {
        onSecretChange(addonManifestSecretName(id), 'delete')
      }
    }
  }

  const addonsStore: JsonStore<InstalledAddon[] | null> = {
    get: () => rawAddonsStore.get(),
    set(data) {
      const before = rawAddonsStore.get()
      rawAddonsStore.set(data)
      emitAddonDiffs(before, rawAddonsStore.get())
    },
    update(updater) {
      const before = rawAddonsStore.get()
      const next = rawAddonsStore.update(updater)
      emitAddonDiffs(before, next)
      return next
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

  const emitLibraryDiffs = (before: LibraryData, after: LibraryData): void => {
    if (!canEnqueue()) return
    const diffs = diffRecords({ library: before }, { library: after })
    if (diffs.length) onRecordDiffs(diffs)
  }

  const libraryStore: JsonStore<LibraryData> = {
    get: () => rawLibraryStore.get(),
    set(data) {
      const before = rawLibraryStore.get()
      rawLibraryStore.set(data)
      emitLibraryDiffs(before, rawLibraryStore.get())
    },
    update(updater) {
      const before = rawLibraryStore.get()
      const next = rawLibraryStore.update(updater)
      emitLibraryDiffs(before, next)
      return next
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
        (a) => !DEFAULT_SEED_IDS.has(a.id) && !(a.id === TORRENTIO_ID && curSettings.torrentioSeeded)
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

    async applyRemoteRecords(records, remoteSecrets): Promise<AppliedCollections> {
      if (records.length === 0) return { settings: false, addons: false, library: false }
      if (remoteSecrets) {
        for (const [name, value] of Object.entries(remoteSecrets)) {
          const addonId = parseAddonManifestSecret(name)
          if (addonId) remoteAddonManifests.set(addonId, value)
        }
      }
      const changed: AppliedCollections = { settings: false, addons: false, library: false }
      const hasSettings = records.some((r) => r.collection === 'settings')
      const hasAddons = records.some((r) => r.collection === 'addons')
      const hasLibrary = records.some(
        (r) =>
          r.collection === 'watched' ||
          r.collection === 'progress' ||
          r.collection === 'watchLater' ||
          r.collection === 'ratings' ||
          r.collection === 'history' ||
          r.collection === 'meta'
      )
      await withRemoteGuard(async () => {
        if (hasSettings) {
          const next = applySettingsRecords(innerSettings.get(), records)
          const legacy = innerSettings.peekLegacyAioUuid()
          rawSettingsStore.set(
            legacy === null ? next : ({ ...next, aiostreams: { ...next.aiostreams, uuid: legacy } } as Partial<Settings>)
          )
          await rawSettingsStore.flush()
          changed.settings = true
        }
        if (hasAddons) {
          const next = applyAddonsRecords(rawAddonsStore.get() ?? [], records, (id) => remoteAddonManifests.get(id))
          rawAddonsStore.set(next)
          await rawAddonsStore.flush()
          changed.addons = true
        }
        if (hasLibrary) {
          const next = applyLibraryRecords(rawLibraryStore.get(), records)
          rawLibraryStore.set(next)
          await rawLibraryStore.flush()
          changed.library = true
        }
      })
      return changed
    },

    async applyRemoteSecrets(plain): Promise<boolean> {
      let addonsUpdated = false
      await withRemoteGuard(async () => {
        for (const [name, value] of Object.entries(plain)) {
          if (!value) continue
          if (SECRET_KEY_SET.has(name)) {
            await innerSecrets.set(name as SecretKey, value)
            continue
          }
          const addonId = parseAddonManifestSecret(name)
          if (addonId) remoteAddonManifests.set(addonId, value)
        }
        const currentAddons = rawAddonsStore.get()
        if (currentAddons && remoteAddonManifests.size > 0) {
          let changed = false
          const hydrated = currentAddons.map((addon) => {
            const url = remoteAddonManifests.get(addon.id)
            if (url && url !== addon.manifestUrl) {
              changed = true
              return { ...addon, manifestUrl: url }
            }
            return addon
          })
          if (changed) {
            rawAddonsStore.set(hydrated)
            await rawAddonsStore.flush()
            addonsUpdated = true
          }
        }
      })
      return addonsUpdated
    },

    async resetToDefaults(): Promise<void> {
      await withRemoteGuard(async () => {
        remoteAddonManifests.clear()
        rawSettingsStore.set(structuredClone(DEFAULT_SETTINGS))
        rawAddonsStore.set([])
        rawLibraryStore.set(blankLibrary())
        for (const key of SECRET_KEYS) {
          await innerSecrets.clear(key)
        }
        await Promise.all([rawSettingsStore.flush(), rawAddonsStore.flush(), rawLibraryStore.flush(), innerSecrets.flush()])
      })
    },

    async flush(): Promise<void> {
      await Promise.all([rawSettingsStore.flush(), rawAddonsStore.flush(), rawLibraryStore.flush(), innerSecrets.flush()])
    }
  }
}
