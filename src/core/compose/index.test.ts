import { describe, expect, it, vi } from 'vitest'
import { LE_API_METHODS } from '@shared/ipc'
import { DEFAULT_SETTINGS, type InstalledAddon, type SecretKey, type Settings } from '@shared/types'
import { blankLibrary, type LibraryData } from '../library/domain'
import type { SkipIntroCache } from '../skipintro'
import type { JsonStore } from '../store/jsonStore'
import { maskSecret, type SecretStore } from '../store/secrets'
import { deepMerge, type SettingsStore } from '../store/settings'
import { createCoreServices, createLeApiHandlers } from './index'

function memStore<T>(initial: T): JsonStore<T> {
  let state = structuredClone(initial)
  return {
    get: () => structuredClone(state),
    set: (next) => { state = structuredClone(next) },
    update: (fn) => { state = structuredClone(fn(structuredClone(state))); return structuredClone(state) },
    flush: async () => {}
  }
}

function memSettings(): SettingsStore {
  let state: Settings = structuredClone(DEFAULT_SETTINGS)
  return {
    get: () => structuredClone(state),
    update: (patch) => { state = deepMerge(state, patch); return structuredClone(state) },
    flush: async () => {},
    peekLegacyAioUuid: () => null,
    clearLegacyAioUuid: () => {}
  }
}

function memSecrets(): SecretStore {
  const map = new Map<SecretKey, string>()
  return {
    async set(key, value) {
      const trimmed = value.trim()
      if (!trimmed) { map.delete(key); return { exists: false, masked: null } }
      map.set(key, trimmed)
      return { exists: true, masked: maskSecret(trimmed) }
    },
    get: (key) => map.get(key) ?? null,
    has: (key) => { const v = map.get(key); return v ? { exists: true, masked: maskSecret(v) } : { exists: false, masked: null } },
    async clear(key) { map.delete(key) },
    async flush() {}
  }
}

describe('core compose', () => {
  it('wires all non-Electron LeApi handlers and *Json variants', async () => {
    const emit = vi.fn()
    const secretStore = memSecrets()
    const settingsStore = memSettings()
    const services = createCoreServices({
      settingsStore,
      secretStore,
      addonsStore: memStore<InstalledAddon[] | null>([]),
      libraryStore: memStore<LibraryData>(blankLibrary()),
      skipIntroStore: memStore<SkipIntroCache>({}),
      fetcher: async (input) => {
        const url = String(input)
        if (url.endsWith('/api/v1/user')) {
          return Response.json({ success: true, data: { uuid: 'aio-uuid-1234', encryptedPassword: 'aio-enc-password' } })
        }
        if (url.endsWith('/manifest.json')) {
          return Response.json({ id: 'aio.addon', name: 'AIO', version: '1.0.0', types: ['movie'], resources: ['stream'], catalogs: [] })
        }
        return new Response(null, { status: 404 })
      },
      emit
    })
    const handlers = createLeApiHandlers(services)

    const keys = Object.keys(handlers).sort()
    const excluded = new Set([
      'playerOpen', 'playerCommand', 'playerClose', 'playerGetSession',
      'dialogsOpenFile', 'addonsOpenTorrentioConfigurator',
      'addonsProvisionAioStreams', 'addonsImportKeysFromAioMetadata', 'addonsFindAioStreamsExport',
      'authGetState', 'authLogin', 'authFirstLoginChoice', 'authLogout',
      'accountSetAvatar', 'accountRemoveAvatar', 'accountChangePassword',
      'syncGetStatus', 'syncNow', 'secretsListMasked'
    ])
    expect(keys).toEqual(LE_API_METHODS.filter((m) => !excluded.has(m)).sort())

    const progress = { type: 'movie' as const, videoId: 'tt-test', metaId: 'tt-test', positionSec: 95, durationSec: 100, updatedAt: Date.now() }
    await handlers.librarySaveProgress(progress)
    expect(await handlers.libraryGetProgressForMeta('tt-test')).toEqual([progress])
    expect(await handlers.libraryGetWatchedForMeta('tt-test')).toHaveLength(1)

    const imported = await handlers.addonsImportKeysFromAioMetadataJson({ config: { apiKeys: { tmdb: 'tmdb-secret-1234', trakt: 'trakt-client-pub' } } })
    expect(imported.importedKeys).toEqual(['tmdb', 'trakt'])
    expect(secretStore.get('tmdb:apiKey')).toBe('tmdb-secret-1234')
    expect(settingsStore.get().keys.traktClientId).toBe('trakt-client-pub')

    await handlers.secretsSet('debrid:alldebrid', 'ad-secret-key-9999')
    const aio = await handlers.addonsProvisionAioStreamsJson({ presets: [] })
    expect(aio.configured).toBe(true)
    expect(emit).toHaveBeenCalledWith('addons:changed', {})

    const list = await handlers.addonsList()
    expect(list).toHaveLength(1)
    expect(list[0].manifestUrl).toBe('')
    expect(JSON.stringify(list)).not.toContain('aio-uuid-1234')
  })
})
