import { readFile, readdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { app } from 'electron'
import type { LeApi, LeEventName, LeEvents } from '@shared/ipc'
import { createAioStreams } from '@core/aiostreams'
import { verifyAllDebrid } from '@core/debrid/verify'
import type { AddonClientService, AddonRegistryService, MetaService } from '@core/services'
import type { Redactor } from '@core/redact'
import { createSkipIntroGetter } from '@core/skipintro'
import type { SecretStore } from '@core/store/secrets'
import type { SettingsStore } from '@core/store/settings'
import { createStreamsFinder } from '@core/streams/find'
import { record, text } from '@core/streams/labels'
import { createSubtitlesFinder } from '@core/subtitles/find'
import { buildTorrentioManifestUrl, TORRENTIO_ID } from '@core/torrentio/config'
import { openTorrentioConfigurator } from '../../torrentio/configurator'
import { refreshTorrentioIfInstalled, seedTorrentioOnce } from '@core/torrentio/seed'
import { createTrakt } from '@core/trakt'

async function readJson(path: string): Promise<unknown> {
  try { return JSON.parse(await readFile(path, 'utf8')) as unknown }
  catch { throw new Error('Impossibile leggere il file JSON selezionato') }
}

async function findNewestExport(): Promise<string | null> {
  const dir = join(homedir(), 'Downloads')
  const files = await readdir(dir, { withFileTypes: true }).catch(() => [])
  const exports = await Promise.all(files.filter((file) => file.isFile() && /^aiostreams-config-.+\.json$/i.test(file.name)).map(async ({ name }) => {
    const path = join(dir, name)
    const info = await stat(path).catch(() => null)
    return { path, modified: info?.mtimeMs ?? -1 }
  }))
  return exports.filter((entry) => entry.modified >= 0).sort((a, b) => b.modified - a.modified || b.path.localeCompare(a.path))[0]?.path ?? null
}

export function createWp2Module(deps: {
  registry: AddonRegistryService
  client: AddonClientService
  meta: MetaService
  settings: SettingsStore
  secrets: SecretStore
  emit: <E extends LeEventName>(event: E, payload: LeEvents[E]) => void
  /** Transport for all WP2 network calls (Electron net.fetch in production). */
  fetcher?: typeof fetch
  redactor?: Redactor
}) {
  const { registry, settings, secrets } = deps
  const aio = createAioStreams(deps)
  const trakt = createTrakt(deps)
  const installTorrentio: LeApi['addonsSaveTorrentioConfig'] = async (config) => {
    const url = buildTorrentioManifestUrl(config, secrets.get('debrid:alldebrid'), {
      includeUncached: settings.get().sources.includeUncached
    })
    try {
      const addon = await registry.installFromUrl(url, { replaceId: TORRENTIO_ID })
      settings.update({ torrentio: { ...config, limit: config.limit ?? 0, minseeders: config.minseeders ?? 0, sizefilter: config.sizefilter ?? '' } })
      await settings.flush()
      // registry.installFromUrl already emitted addons:changed
      const redact = await deps.redactor?.current()
      return redact ? redact({ ...addon, manifestUrl: '' }) : { ...addon, manifestUrl: '' }
    } catch { throw new Error('Impossibile salvare la configurazione di Torrentio') }
  }
  async function refreshDebridDependentAddons(): Promise<void> {
    const results = await Promise.allSettled([refreshTorrentioIfInstalled({ registry, install: () => installTorrentio(settings.get().torrentio) }), aio.refresh()])
    const failure = results.find((result) => result.status === 'rejected')
    if (failure?.status === 'rejected') throw failure.reason
  }
  const handlers = {
    addonsSaveTorrentioConfig: installTorrentio,
    addonsOpenTorrentioConfigurator: () => openTorrentioConfigurator(installTorrentio, async (key) => {
      // A key typed into the official page is kept only when none is configured yet.
      if (!secrets.get('debrid:alldebrid')) await secrets.set('debrid:alldebrid', key)
    }),
    addonsProvisionAioStreams: async (path) => {
      return aio.provision(await readJson(path))
    },
    addonsImportKeysFromAioMetadata: async (path) => {
      const exported = record(await readJson(path))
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
    addonsFindAioStreamsExport: findNewestExport,
    addonsVerifyDebrid: (key) => verifyAllDebrid(key ?? secrets.get('debrid:alldebrid'), deps.fetcher),
    streamsFind: createStreamsFinder(deps),
    subtitlesFind: createSubtitlesFinder(deps),
    skipIntroGet: createSkipIntroGetter(join(app.getPath('userData'), 'skipintro.json'), deps.fetcher),
    traktDeviceLoginStart: trakt.start,
    traktDeviceLoginPoll: trakt.poll,
    traktDeviceLoginLogout: trakt.logout
  } satisfies Partial<LeApi>
  const seedTorrentio = async (): Promise<void> => {
    await seedTorrentioOnce({ settings, registry, install: () => installTorrentio(settings.get().torrentio) })
    if (settings.consumeTorrentioMigrated?.()) {
      await refreshTorrentioIfInstalled({ registry, install: () => installTorrentio(settings.get().torrentio) })
    }
  }
  return { handlers, services: { trakt, refreshDebridDependentAddons, seedTorrentio } }
}
