import { join } from 'node:path'
import type { LeEvents } from '@shared/ipc'
import type { SettingsReader } from '@core/services'
import type { SecretCrypto, SecretStore } from '@core/store/secrets'
import type { FetchJsonTransport } from '@core/addons/client'
import { createAddonFileStore } from '@core/addons/registry'
import { createLibraryFileStore } from '@core/library'
import { createCatalogHandlers, createCatalogServices, publicAddon } from '@core/compose'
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
}

export { publicAddon }

export function createWp1Module({ userDataDir, settings, secrets, emit, request = fetch, traktToken, crypto }: Wp1Deps) {
  const services = createCatalogServices({
    addonsStore: createAddonFileStore(join(userDataDir, 'addons.json'), crypto),
    libraryStore: createLibraryFileStore(join(userDataDir, 'library.json')),
    settings,
    secrets,
    emit,
    request,
    traktToken
  })
  const handlers: PartialLeApiHandlers = createCatalogHandlers(services)
  return {
    handlers,
    services: {
      registry: services.registry,
      client: services.client,
      meta: services.meta,
      library: services.library,
      redactor: services.redactor
    }
  }
}
