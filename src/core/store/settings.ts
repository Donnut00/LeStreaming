import { DEFAULT_SETTINGS, type DeepPartial, type Settings } from '@shared/types'
import { createJsonStore, type JsonStore } from './jsonStore'

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function deepMerge<T>(base: T, patch: DeepPartial<T> | Partial<T>): T {
  if (!isPlainObject(base) || !isPlainObject(patch)) {
    return (patch === undefined ? base : patch) as T
  }
  const patchRecord = patch as Record<string, unknown>
  const result: Record<string, unknown> = { ...base }
  for (const key of Object.keys(patchRecord)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue
    const patchVal = patchRecord[key]
    if (patchVal === undefined) continue
    const baseVal = result[key]
    if (isPlainObject(baseVal) && isPlainObject(patchVal)) {
      result[key] = deepMerge(baseVal, patchVal)
    } else {
      result[key] = structuredClone(patchVal)
    }
  }
  return result as T
}

export interface SettingsStoreOptions {
  filePath: string
  debounceMs?: number
  store?: JsonStore<Partial<Settings>>
}

/** Legacy settings.json stored the AIOStreams uuid; it is a secret and must never reach the renderer. */
function withoutUuid<T>(settings: T): T {
  const aio = (settings as { aiostreams?: Record<string, unknown> }).aiostreams
  if (!aio || !('uuid' in aio)) return settings
  const rest = { ...aio }
  delete rest.uuid
  return { ...settings, aiostreams: rest } as T
}

const OLD_DEFAULT_PROVIDERS = new Set(['yts', 'eztv', 'rarbg', '1337x', 'thepiratebay', 'kickasstorrents', 'torrentgalaxy', 'ilcorsaronero'])

function isOldDefaultProviders(providers: unknown): boolean {
  return Array.isArray(providers) && providers.length === OLD_DEFAULT_PROVIDERS.size && providers.every((p) => typeof p === 'string' && OLD_DEFAULT_PROVIDERS.has(p))
}

export interface SettingsStore {
  get(): Settings
  update(patch: DeepPartial<Settings>): Settings
  flush(): Promise<void>
  /** Returns a legacy plaintext aiostreams.uuid without removing it (it survives other updates until cleared). */
  peekLegacyAioUuid(): string | null
  /** Removes the legacy uuid from disk data; call only after it was stored safely elsewhere. */
  clearLegacyAioUuid(): void
  /** Returns true once if old 8-provider default was migrated to [] on load. */
  consumeTorrentioMigrated?(): boolean
}

export function createSettingsStore(options: SettingsStoreOptions): SettingsStore {
  const store = options.store ?? createJsonStore<Partial<Settings>>({
    filePath: options.filePath,
    schemaVersion: 1,
    defaults: DEFAULT_SETTINGS,
    debounceMs: options.debounceMs ?? 150
  })

  let torrentioMigrated = false
  const initial = store.get()
  if (isOldDefaultProviders(initial.torrentio?.providers)) {
    store.set({ ...initial, torrentio: { ...initial.torrentio, providers: [] } as Settings['torrentio'] })
    torrentioMigrated = true
  }

  return {
    get(): Settings {
      return withoutUuid(deepMerge(DEFAULT_SETTINGS, store.get()))
    },
    update(patch: DeepPartial<Settings>): Settings {
      const merged = withoutUuid(deepMerge(this.get(), patch))
      const legacy = (store.get().aiostreams as { uuid?: unknown } | undefined)?.uuid
      // A not-yet-migrated legacy uuid must survive unrelated updates.
      store.set(legacy === undefined ? merged : { ...merged, aiostreams: { ...merged.aiostreams, uuid: legacy } } as Partial<Settings>)
      return merged
    },
    flush(): Promise<void> {
      return store.flush()
    },
    peekLegacyAioUuid(): string | null {
      const uuid = (store.get().aiostreams as { uuid?: unknown } | undefined)?.uuid
      return typeof uuid === 'string' && uuid ? uuid : null
    },
    clearLegacyAioUuid(): void {
      const raw = store.get()
      if ((raw.aiostreams as { uuid?: unknown } | undefined)?.uuid !== undefined) store.set(withoutUuid(raw))
    },
    consumeTorrentioMigrated(): boolean {
      const was = torrentioMigrated
      torrentioMigrated = false
      return was
    }
  }
}
