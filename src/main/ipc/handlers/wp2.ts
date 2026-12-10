import { readFile, readdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { app } from 'electron'
import type { LeApi, LeEventName, LeEvents } from '@shared/ipc'
import { createAioStreams } from '../../aiostreams'
import { verifyAllDebrid } from '../../debrid/verify'
import type { AddonClientService, AddonRegistryService, MetaService } from '../../services'
import { createSkipIntroGetter } from '../../skipintro'
import type { SecretStore } from '../../store/secrets'
import type { SettingsStore } from '../../store/settings'
import { createStreamsFinder } from '../../streams/find'
import { record, text } from '../../streams/labels'
import { createSubtitlesFinder } from '../../subtitles/find'
import { buildTorrentioManifestUrl, TORRENTIO_ID } from '../../torrentio/config'
import { openTorrentioConfigurator } from '../../torrentio/configurator'
import { createTrakt } from '../../trakt'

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
}) {
  const { registry, settings, secrets, emit } = deps
  const aio = createAioStreams(deps)
  const trakt = createTrakt(deps)
  const installTorrentio: LeApi['addonsSaveTorrentioConfig'] = async (config) => {
    const url = buildTorrentioManifestUrl(config, secrets.get('debrid:alldebrid'))
    try {
      const addon = await registry.installFromUrl(url, { replaceId: TORRENTIO_ID })
      settings.update({ torrentio: { ...config, limit: config.limit ?? 0, minseeders: config.minseeders ?? 0, sizefilter: config.sizefilter ?? '' } })
      await settings.flush()
      emit('addons:changed', {})
      return { ...addon, manifestUrl: '' }
    } catch { throw new Error('Impossibile salvare la configurazione di Torrentio') }
  }
  async function refreshDebridDependentAddons(): Promise<void> {
    const results = await Promise.allSettled([installTorrentio(settings.get().torrentio), aio.refresh()])
    const failure = results.find((result) => result.status === 'rejected')
    if (failure?.status === 'rejected') throw failure.reason
  }
  const handlers = {
    addonsSaveTorrentioConfig: installTorrentio,
    addonsOpenTorrentioConfigurator: () => openTorrentioConfigurator(installTorrentio),
    addonsProvisionAioStreams: async (path) => {
      const state = await aio.provision(await readJson(path))
      emit('addons:changed', {})
      return state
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
    addonsVerifyDebrid: (key) => verifyAllDebrid(key ?? secrets.get('debrid:alldebrid')),
    streamsFind: createStreamsFinder(deps),
    subtitlesFind: createSubtitlesFinder(deps),
    skipIntroGet: createSkipIntroGetter(join(app.getPath('userData'), 'skipintro.json')),
    traktDeviceLoginStart: trakt.start,
    traktDeviceLoginPoll: trakt.poll,
    traktDeviceLoginLogout: trakt.logout
  } satisfies Partial<LeApi>
  return { handlers, services: { trakt, refreshDebridDependentAddons } }
}
