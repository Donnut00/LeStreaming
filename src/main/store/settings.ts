import { DEFAULT_SETTINGS, type DeepPartial, type Settings } from '@shared/types'
import { createJsonStore } from './jsonStore'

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
}

/** Legacy settings.json stored the AIOStreams uuid; it is a secret and must never reach the renderer. */
function withoutUuid<T>(settings: T): T {
  const aio = (settings as { aiostreams?: Record<string, unknown> }).aiostreams
  if (!aio || !('uuid' in aio)) return settings
  const rest = { ...aio }
  delete rest.uuid
  return { ...settings, aiostreams: rest } as T
}

export interface SettingsStore {
  get(): Settings
  update(patch: DeepPartial<Settings>): Settings
  flush(): Promise<void>
  /** One-shot: returns (and removes from disk data) a legacy plaintext aiostreams.uuid, if any. */
  takeLegacyAioUuid(): string | null
}

export function createSettingsStore(options: SettingsStoreOptions): SettingsStore {
  const store = createJsonStore<Partial<Settings>>({
    filePath: options.filePath,
    schemaVersion: 1,
    defaults: DEFAULT_SETTINGS,
    debounceMs: options.debounceMs ?? 150
  })

  return {
    get(): Settings {
      return withoutUuid(deepMerge(DEFAULT_SETTINGS, store.get()))
    },
    update(patch: DeepPartial<Settings>): Settings {
      const merged = withoutUuid(deepMerge(this.get(), patch))
      store.set(merged)
      return merged
    },
    flush(): Promise<void> {
      return store.flush()
    },
    takeLegacyAioUuid(): string | null {
      const raw = store.get()
      const uuid = (raw.aiostreams as { uuid?: unknown } | undefined)?.uuid
      if (uuid === undefined) return null
      store.set(withoutUuid(raw))
      return typeof uuid === 'string' && uuid ? uuid : null
    }
  }
}
