import type { LeApi, LeEvents } from '@shared/ipc'
import type { InstalledAddon } from '@shared/types'
import { createAddonClient, type FetchJsonTransport } from '../addons/client'
import { CINEMETA, TMDB, TRAKT } from '../addons/manifests'
import { createTmdb } from '../addons/native/tmdb'
import { createTrakt as createNativeTrakt } from '../addons/native/trakt'
import { createAddonRegistry } from '../addons/registry'
import { createAioStreams } from '../aiostreams'
import { verifyAllDebrid } from '../debrid/verify'
import { createSafeFetch } from '../http/safeFetch'
import { createLibrary } from '../library'
import type { LibraryData } from '../library/domain'
import { createMeta } from '../meta/aggregate'
import { createCatalogs } from '../meta/catalogs'
import { createRedactor, type Redact, type Redactor } from '../redact'
import type { AddonClientService, AddonRegistryService, MetaService, SettingsReader } from '../services'
import { createSkipIntroGetter, type SkipIntroCache } from '../skipintro'
import type { JsonStore } from '../store/jsonStore'
import type { SecretStore } from '../store/secrets'
import type { SettingsStore } from '../store/settings'
import { createStreamsFinder } from '../streams/find'
import { record, text } from '../streams/labels'
import { createSubtitlesFinder, createSubtitlesTextFetcher } from '../subtitles/find'
import { buildTorrentioManifestUrl, TORRENTIO_ID } from '../torrentio/config'
import { refreshTorrentioIfInstalled, seedTorrentioOnce } from '../torrentio/seed'
import { createTrakt } from '../trakt'

export type CoreEventName = 'streams:partial' | 'library:changed' | 'addons:changed' | 'settings:changed'
export type CoreEmit = <E extends CoreEventName>(event: E, payload: LeEvents[E]) => void

export type ExcludedLeApiMethod =
  | 'playerOpen'
  | 'playerCommand'
  | 'playerClose'
  | 'playerGetSession'
  | 'dialogsOpenFile'
  | 'addonsOpenTorrentioConfigurator'
  | 'addonsProvisionAioStreams'
  | 'addonsImportKeysFromAioMetadata'
  | 'addonsFindAioStreamsExport'
  | 'authGetState'
  | 'authLogin'
  | 'authFirstLoginChoice'
  | 'authLogout'
  | 'accountSetAvatar'
  | 'accountRemoveAvatar'
  | 'accountChangePassword'
  | 'syncGetStatus'
  | 'syncNow'
  | 'secretsListMasked'

export type CoreLeApiHandlers = Omit<LeApi, ExcludedLeApiMethod>

export interface CoreServiceDeps {
  settingsStore: SettingsStore
  secretStore: SecretStore
  addonsStore: JsonStore<InstalledAddon[] | null>
  libraryStore: JsonStore<LibraryData>
  skipIntroStore: JsonStore<SkipIntroCache>
  fetcher?: typeof fetch
  allowPrivateNetwork?: boolean
  allowedAioStreamsOrigins?: readonly string[]
  emit: CoreEmit
  traktToken?: () => Promise<string | null>
}

export interface CatalogServiceDeps {
  addonsStore: JsonStore<InstalledAddon[] | null>
  libraryStore: JsonStore<LibraryData>
  settings: SettingsReader
  secrets: Pick<SecretStore, 'get'>
  emit: <E extends 'addons:changed' | 'library:changed'>(event: E, payload: LeEvents[E]) => void
  request?: FetchJsonTransport
  traktToken?: () => Promise<string | null>
}

export interface ActionServiceDeps {
  registry: AddonRegistryService
  client: AddonClientService
  meta: MetaService
  settings: SettingsStore
  secrets: SecretStore
  skipIntroStore: JsonStore<SkipIntroCache>
  emit: <E extends 'streams:partial'>(event: E, payload: LeEvents[E]) => void
  fetcher?: typeof fetch
  allowPrivateNetwork?: boolean
  allowedAioStreamsOrigins?: readonly string[]
  redactor?: Redactor
}

// Keep the existing renderer contract, but never send private installation URLs over IPC/RPC.
// Provider-supplied manifest text (name/description/...) is scrubbed of any configured secret too.
export const publicAddon = (addon: InstalledAddon, redact?: Redact): InstalledAddon => {
  const pub = { ...addon, manifestUrl: '' }
  return redact ? redact(pub) : pub
}

export function createCatalogServices({ addonsStore, libraryStore, settings, secrets, emit, request = fetch, traktToken }: CatalogServiceDeps) {
  const client = createAddonClient(request)
  const registry = createAddonRegistry({
    store: addonsStore,
    fetchManifest: client.fetchManifest,
    changed: () => {
      meta.invalidate()
      catalogs.invalidate()
      emit('addons:changed', {})
    }
  })
  const tmdb = createTmdb(() => secrets.get('tmdb:apiKey'), request)
  const meta = createMeta(registry, client, tmdb)
  const nativeTrakt = createNativeTrakt({
    request,
    clientId: () => settings.get().keys.traktClientId,
    accessToken: () => secrets.get('trakt:accessToken'),
    freshToken: traktToken,
    async artwork(type, imdb, tmdbId) {
      if (tmdb.available()) {
        const id = tmdbId ?? (imdb ? await tmdb.find(type, imdb).catch(() => null) : null)
        const tmdbArtwork = id ? await tmdb.artwork(type, id).catch(() => null) : null
        if (tmdbArtwork?.poster) return tmdbArtwork
      }
      return imdb ? meta.cinemetaArtwork(type, imdb) : null
    }
  })
  const catalogs = createCatalogs(registry, client, meta, tmdb, nativeTrakt)
  const library = createLibrary({
    store: libraryStore,
    meta,
    changed: (metaId) => emit('library:changed', metaId ? { metaId } : {})
  })
  const redactor = createRedactor({ registry, secrets })
  return { registry, client, tmdb, meta, nativeTrakt, catalogs, library, redactor, settings, secrets }
}

export function createActionServices(deps: ActionServiceDeps) {
  const { registry, settings, secrets, fetcher = fetch } = deps
  const aio = createAioStreams({ settings, secrets, registry, fetcher, allowedOrigins: deps.allowedAioStreamsOrigins })
  const trakt = createTrakt({ settings, secrets, meta: deps.meta, fetcher })
  const installTorrentio: LeApi['addonsSaveTorrentioConfig'] = async (config) => {
    const url = buildTorrentioManifestUrl(config, secrets.get('debrid:alldebrid'), {
      includeUncached: settings.get().sources.includeUncached
    })
    try {
      const addon = await registry.installFromUrl(url, { replaceId: TORRENTIO_ID })
      settings.update({ torrentio: { ...config, limit: config.limit ?? 0, minseeders: config.minseeders ?? 0, sizefilter: config.sizefilter ?? '' } })
      await settings.flush()
      // registry.installFromUrl already emitted addons:changed
      return publicAddon(addon, await deps.redactor?.current())
    } catch { throw new Error('Impossibile salvare la configurazione di Torrentio') }
  }
  async function refreshDebridDependentAddons(): Promise<void> {
    const results = await Promise.allSettled([
      refreshTorrentioIfInstalled({ registry, install: () => installTorrentio(settings.get().torrentio) }),
      aio.refresh()
    ])
    const failure = results.find((result) => result.status === 'rejected')
    if (failure?.status === 'rejected') throw failure.reason
  }
  const seedTorrentio = async (): Promise<void> => {
    await seedTorrentioOnce({ settings, registry, install: () => installTorrentio(settings.get().torrentio) })
    if (settings.consumeTorrentioMigrated?.()) {
      await refreshTorrentioIfInstalled({ registry, install: () => installTorrentio(settings.get().torrentio) })
    }
  }
  return {
    aio,
    trakt,
    installTorrentio,
    refreshDebridDependentAddons,
    seedTorrentio,
    streamsFind: createStreamsFinder(deps),
    subtitlesFind: createSubtitlesFinder(deps),
    subtitlesFetchText: createSubtitlesTextFetcher({ fetcher, allowPrivate: deps.allowPrivateNetwork }),
    skipIntroGet: createSkipIntroGetter(deps.skipIntroStore, fetcher),
    settings,
    secrets,
    fetcher
  }
}

export function createCoreServices(deps: CoreServiceDeps) {
  const fetcher = createSafeFetch({ allowPrivate: deps.allowPrivateNetwork ?? true, fetcher: deps.fetcher })
  let getTraktToken: () => Promise<string | null> = async () => deps.secretStore.get('trakt:accessToken')
  const catalog = createCatalogServices({
    addonsStore: deps.addonsStore,
    libraryStore: deps.libraryStore,
    settings: deps.settingsStore,
    secrets: deps.secretStore,
    emit: deps.emit,
    request: fetcher,
    traktToken: () => (deps.traktToken ? deps.traktToken() : getTraktToken())
  })
  const actions = createActionServices({
    registry: catalog.registry,
    client: catalog.client,
    meta: catalog.meta,
    settings: deps.settingsStore,
    secrets: deps.secretStore,
    skipIntroStore: deps.skipIntroStore,
    emit: deps.emit,
    fetcher,
    allowPrivateNetwork: deps.allowPrivateNetwork,
    allowedAioStreamsOrigins: deps.allowedAioStreamsOrigins,
    redactor: catalog.redactor
  })
  getTraktToken = () => actions.trakt.getAccessToken()
  return { ...catalog, ...actions, settings: deps.settingsStore, secrets: deps.secretStore, allowedAioStreamsOrigins: deps.allowedAioStreamsOrigins }
}

export type CoreServices = ReturnType<typeof createCoreServices>

export function createSettingsSecretHandlers(deps: { settings: SettingsStore; secrets: SecretStore; allowedAioStreamsOrigins?: readonly string[] }): Pick<
  CoreLeApiHandlers,
  'settingsGet' | 'settingsUpdate' | 'secretsSet' | 'secretsHas' | 'secretsClear'
> {
  const allowedAio = deps.allowedAioStreamsOrigins ? new Set(deps.allowedAioStreamsOrigins) : null
  return {
    settingsGet: async () => deps.settings.get(),
    settingsUpdate: async (patch) => {
      if (allowedAio && patch && typeof patch === 'object' && !Array.isArray(patch) && 'aiostreams' in patch) {
        const aio = (patch as { aiostreams?: unknown }).aiostreams
        if (aio !== undefined) {
          if (!aio || typeof aio !== 'object' || Array.isArray(aio)) throw new Error('Istanza AIOStreams non consentita')
          const aioObj = aio as Record<string, unknown>
          if (aioObj.provisionedInstance !== undefined) throw new Error('Istanza AIOStreams non consentita')
          if (aioObj.instance !== undefined) {
            let ok = false
            if (typeof aioObj.instance === 'string') {
              try {
                const u = new URL(aioObj.instance)
                ok = u.protocol === 'https:' && !u.username && !u.password && u.pathname === '/' && !u.search && !u.hash && allowedAio.has(u.origin)
              } catch { /* invalid url */ }
            }
            if (!ok) throw new Error('Istanza AIOStreams non consentita')
          }
        }
      }
      const next = deps.settings.update(patch)
      await deps.settings.flush()
      return next
    },
    secretsSet: async (key, value) => deps.secrets.set(key, value),
    secretsHas: async (key) => deps.secrets.has(key),
    secretsClear: async (key) => deps.secrets.clear(key)
  }
}

export function createCatalogHandlers(services: ReturnType<typeof createCatalogServices>) {
  const { registry, meta, catalogs, library, redactor, settings, secrets } = services
  return {
    addonsList: async () => {
      const addons = await registry.list()
      const redact = await redactor.current()
      return addons.map((a) => publicAddon(a, redact))
    },
    addonsInstall: async (url: string) => {
      const addon = await registry.installFromUrl(url)
      return publicAddon(addon, await redactor.current())
    },
    addonsUninstall: registry.remove,
    addonsToggle: async (id: string, enabled: boolean) => {
      const addon = await registry.toggle(id, enabled)
      return publicAddon(addon, await redactor.current())
    },
    addonsReorder: async (ids: string[]) => {
      const addons = await registry.reorder(ids)
      const redact = await redactor.current()
      return addons.map((a) => publicAddon(a, redact))
    },
    async addonsGetConfig(id: string): Promise<Record<string, unknown>> {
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
    librarySaveProgress: (progress: import('@shared/types').Progress) => library.saveProgress({ progress, meta: { id: progress.metaId, type: progress.type, name: progress.metaId } }),
    libraryGetRatings: library.getRatings,
    libraryGetTitleRatings: library.getTitleRatings,
    librarySetRating: library.setRating,
    libraryGetStatus: library.getStatus
  }
}

export function createActionHandlers(services: ReturnType<typeof createActionServices>) {
  const { aio, trakt, installTorrentio, refreshDebridDependentAddons, settings, secrets, fetcher } = services
  return {
    addonsSaveTorrentioConfig: installTorrentio,
    addonsProvisionAioStreamsJson: async (config: unknown) => aio.provision(config),
    addonsImportKeysFromAioMetadataJson: async (config: unknown) => {
      const exported = record(config)
      const keys = record(record(exported?.config)?.apiKeys)
      if (!record(exported?.config)) throw new Error('Il file non contiene una configurazione AIOMetadata valida')
      const importedKeys: string[] = []
      const tmdb = text(keys?.tmdb)
      if (tmdb) { await secrets.set('tmdb:apiKey', tmdb); importedKeys.push('tmdb') }
      const traktClientId = text(keys?.trakt)
      if (traktClientId) { settings.update({ keys: { traktClientId } }); await settings.flush(); importedKeys.push('trakt') }
      return { importedKeys }
    },
    addonsRefreshDebrid: refreshDebridDependentAddons,
    addonsVerifyDebrid: (key?: string) => verifyAllDebrid(key ?? secrets.get('debrid:alldebrid'), fetcher),
    streamsFind: services.streamsFind,
    subtitlesFind: services.subtitlesFind,
    subtitlesFetchText: services.subtitlesFetchText,
    skipIntroGet: services.skipIntroGet,
    traktDeviceLoginStart: trakt.start,
    traktDeviceLoginPoll: trakt.poll,
    traktDeviceLoginLogout: trakt.logout
  }
}

export function createLeApiHandlers(services: CoreServices): CoreLeApiHandlers {
  return {
    ...createSettingsSecretHandlers(services),
    ...createCatalogHandlers(services),
    ...createActionHandlers(services)
  }
}
