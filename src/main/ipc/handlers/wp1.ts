import { join } from 'node:path'
import type { LeEvents } from '@shared/ipc'
import type { InstalledAddon } from '@shared/types'
import type { SettingsReader } from '@core/services'
import type { SecretCrypto, SecretStore } from '@core/store/secrets'
import type { JsonStore } from '@core/store/jsonStore'
import type { LibraryData } from '@core/library/domain'
import { createAddonClient, type FetchJsonTransport } from '@core/addons/client'
import { CINEMETA, TMDB, TRAKT } from '@core/addons/manifests'
import { createAddonRegistry } from '@core/addons/registry'
import { createTmdb } from '@core/addons/native/tmdb'
import { createTrakt } from '@core/addons/native/trakt'
import { createRedactor, type Redact } from '@core/redact'
import { createMeta } from '@core/meta/aggregate'
import { createCatalogs } from '@core/meta/catalogs'
import { createLibrary } from '@core/library'
import type { PartialLeApiHandlers } from '../registry'

interface Wp1Deps {
  userDataDir: string
  settings: SettingsReader
  secrets: Pick<SecretStore, 'get'>
  emit<E extends 'addons:changed' | 'library:changed'>(event: E, payload: LeEvents[E]): void
  request?: FetchJsonTransport
  /** Returns a non-expired Trakt access token (refreshing when needed). */
  traktToken?: () => Promise<string | null>
  /** Encrypts addon manifest URLs at rest. */
  crypto?: SecretCrypto
  addonsStore?: JsonStore<InstalledAddon[] | null>
  libraryStore?: JsonStore<LibraryData>
}

// Keep the existing renderer contract, but never send private installation URLs over IPC.
// Provider-supplied manifest text (name/description/...) is scrubbed of any configured secret too.
export const publicAddon = (addon: InstalledAddon, redact?: Redact): InstalledAddon => {
  const pub = { ...addon, manifestUrl: '' }
  return redact ? redact(pub) : pub
}

export function createWp1Module({ userDataDir, settings, secrets, emit, request = fetch, traktToken, crypto, addonsStore, libraryStore }: Wp1Deps) {
  const client = createAddonClient(request)
  const registry = createAddonRegistry({
    ...(addonsStore ? { store: addonsStore } : { filePath: join(userDataDir, 'addons.json'), crypto }),
    fetchManifest: client.fetchManifest,
    changed: () => {
      meta.invalidate()
      catalogs.invalidate()
      emit('addons:changed', {})
    }
  })
  const tmdb = createTmdb(() => secrets.get('tmdb:apiKey'), request)
  const meta = createMeta(registry, client, tmdb)
  const trakt = createTrakt({
    request, clientId: () => settings.get().keys.traktClientId, accessToken: () => secrets.get('trakt:accessToken'), freshToken: traktToken,
    async artwork(type, imdb, tmdbId) {
      if (tmdb.available()) {
        const id = tmdbId ?? (imdb ? await tmdb.find(type, imdb).catch(() => null) : null)
        const tmdbArtwork = id ? await tmdb.artwork(type, id).catch(() => null) : null
        if (tmdbArtwork?.poster) return tmdbArtwork
      }
      return imdb ? meta.cinemetaArtwork(type, imdb) : null
    }
  })
  const catalogs = createCatalogs(registry, client, meta, tmdb, trakt)
  const library = createLibrary({
    ...(libraryStore ? { store: libraryStore } : { filePath: join(userDataDir, 'library.json') }),
    meta,
    changed: (metaId) => emit('library:changed', metaId ? { metaId } : {})
  })
  const redactor = createRedactor({ registry, secrets })
  const handlers: PartialLeApiHandlers = {
    addonsList: async () => { const addons = await registry.list(); const redact = await redactor.current(); return addons.map((a) => publicAddon(a, redact)) },
    addonsInstall: async (url) => { const addon = await registry.installFromUrl(url); return publicAddon(addon, await redactor.current()) },
    addonsUninstall: registry.remove,
    addonsToggle: async (id, enabled) => { const addon = await registry.toggle(id, enabled); return publicAddon(addon, await redactor.current()) },
    addonsReorder: async (ids) => { const addons = await registry.reorder(ids); const redact = await redactor.current(); return addons.map((a) => publicAddon(a, redact)) },
    async addonsGetConfig(id) {
      const addon = (await registry.list()).find((a) => a.id === id)
      if (!addon) return {}
      if (id === TMDB) return { hasApiKey: Boolean(secrets.get('tmdb:apiKey')) }
      if (id === TRAKT) return { hasClientId: Boolean(settings.get().keys.traktClientId), connected: Boolean(secrets.get('trakt:accessToken')) }
      if (id.toLowerCase().includes('torrentio')) return { ...settings.get().torrentio }
      if (id.toLowerCase().includes('aiostreams')) {
        const { hasPassword, lastSyncedAt } = settings.get().aiostreams
        return { hasPassword, lastSyncedAt }
      }
      if (id === CINEMETA) return {}
      return { configurable: addon.configurable }
    },
    catalogsListRows: catalogs.listRows,
    catalogsLoadPage: catalogs.loadPage,
    metaGet: meta.get,
    search: catalogs.search,
    libraryGetContinueWatching: library.getContinueWatching,
    libraryGetWatchLater: library.getWatchLater,
    libraryAddWatchLater: library.addWatchLater,
    libraryRemoveWatchLater: library.removeWatchLater,
    libraryReorderWatchLater: library.reorderWatchLater,
    libraryMarkWatched: library.markWatched,
    libraryMarkUnwatched: library.markUnwatched,
    libraryMarkSeasonWatched: library.markSeasonWatched,
    libraryGetWatchedForMeta: library.getWatchedForMeta,
    libraryGetHistory: library.getHistory,
    libraryGetStats: library.getStats,
    libraryGetProgressForMeta: library.getProgressForMeta,
    libraryGetRatings: library.getRatings,
    libraryGetTitleRatings: library.getTitleRatings,
    librarySetRating: library.setRating,
    libraryGetStatus: library.getStatus
  }
  return { handlers, services: { registry, client, meta, library, redactor } }
}
