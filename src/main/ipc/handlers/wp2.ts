import { readFile, readdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { app } from 'electron'
import type { LeApi, LeEventName, LeEvents } from '@shared/ipc'
import { createActionHandlers, createActionServices } from '@core/compose'
import type { AddonClientService, AddonRegistryService, MetaService } from '@core/services'
import type { Redactor } from '@core/redact'
import type { SkipIntroCache } from '@core/skipintro'
import { createJsonStore } from '@core/store/jsonStore'
import type { SecretStore } from '@core/store/secrets'
import type { SettingsStore } from '@core/store/settings'
import { openTorrentioConfigurator } from '../../torrentio/configurator'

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
  const services = createActionServices({
    ...deps,
    skipIntroStore: createJsonStore<SkipIntroCache>({ filePath: join(app.getPath('userData'), 'skipintro.json'), schemaVersion: 1, defaults: {} })
  })
  const coreHandlers = createActionHandlers(services)
  const handlers = {
    ...coreHandlers,
    addonsOpenTorrentioConfigurator: () => openTorrentioConfigurator(services.installTorrentio, async (key) => {
      // A key typed into the official page is kept only when none is configured yet.
      if (!deps.secrets.get('debrid:alldebrid')) await deps.secrets.set('debrid:alldebrid', key)
    }),
    addonsProvisionAioStreams: async (path) => coreHandlers.addonsProvisionAioStreamsJson(await readJson(path)),
    addonsImportKeysFromAioMetadata: async (path) => coreHandlers.addonsImportKeysFromAioMetadataJson(await readJson(path)),
    addonsFindAioStreamsExport: findNewestExport
  } satisfies Partial<LeApi>
  return {
    handlers,
    services: {
      trakt: services.trakt,
      refreshDebridDependentAddons: services.refreshDebridDependentAddons,
      seedTorrentio: services.seedTorrentio,
      streamsFind: services.streamsFind
    }
  }
}
