import { randomBytes } from 'node:crypto'
import type { AioStreamsState, SecretKey } from '@shared/types'
import type { AddonRegistryService } from '../services'
import type { SettingsStore } from '../store/settings'
import type { SecretStore } from '../store/secrets'
import { missingKey } from '../debrid/verify'
import { record, text } from '../streams/labels'

const DEFAULT = 'https://aiostreams.elfhosted.com'
const FALLBACK = 'https://aiostreams.viren070.me'
type Config = Record<string, unknown>

/** Updates the AllDebrid service in place (keeping any other property), appending it only when missing. */
export function injectKey(config: Config, key: string | null): Config {
  const services = Array.isArray(config.services) ? [...config.services as unknown[]] : []
  const index = services.findIndex((entry) => record(entry)?.id === 'alldebrid')
  const current = record(services[index])
  const otherCredentials = { ...record(current?.credentials) }
  delete otherCredentials.apiKey
  const entry = { ...current, id: 'alldebrid', enabled: !!key, credentials: key ? { ...otherCredentials, apiKey: key } : otherCredentials }
  if (index >= 0) services[index] = entry
  else services.push(entry)
  return { ...config, services }
}

class HttpFailure extends Error {
  constructor(readonly status: number | undefined) { super('Impossibile sincronizzare AIOStreams. Controlla l’istanza e riprova.') }
}

/** Moves a legacy plaintext `settings.aiostreams.uuid` into the SecretStore (idempotent). */
export async function migrateLegacyAioUuid(settings: Pick<SettingsStore, 'peekLegacyAioUuid' | 'clearLegacyAioUuid' | 'update' | 'flush' | 'get'>, secrets: Pick<SecretStore, 'set'>): Promise<void> {
  const uuid = settings.peekLegacyAioUuid()
  if (!uuid) return
  await secrets.set('aiostreams:uuid', uuid) // throws (legacy uuid kept) when the secret store is unavailable
  settings.update({ aiostreams: { configured: true, provisionedInstance: settings.get().aiostreams.instance } })
  settings.clearLegacyAioUuid()
  await settings.flush()
}

export function createAioStreams(deps: { settings: SettingsStore; secrets: SecretStore; registry: Pick<AddonRegistryService, 'installFromUrl'>; fetcher?: typeof fetch }) {
  const fail = (): Error => new Error('Impossibile sincronizzare AIOStreams. Controlla l’istanza e riprova.')
  const fetcher = deps.fetcher ?? fetch
  let queue: Promise<unknown> = Promise.resolve()
  function serialized<T>(task: () => Promise<T>): Promise<T> {
    const next = queue.then(task)
    queue = next.catch(() => undefined)
    return next
  }
  function origin(value: string): string {
    try {
      const url = new URL(value)
      if (url.protocol === 'https:' && !url.username && !url.password && url.pathname === '/' && !url.search && !url.hash) return url.origin
    } catch { /* malformed configured instance */ }
    throw new Error('Inserisci l’indirizzo HTTPS dell’istanza AIOStreams')
  }
  async function request(instance: string, method: 'POST' | 'PUT' | 'GET', body?: Config, auth?: string): Promise<Config | undefined> {
    let status: number | undefined
    try {
      const response = await fetcher(`${instance}/api/v1/user`, {
        method, signal: AbortSignal.timeout(15_000), redirect: 'error',
        headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(auth ? { Authorization: auth } : {}) },
        body: body && JSON.stringify(body)
      })
      status = response.status
      if (response.status === 204) return undefined
      const result = record(await response.json())
      if (response.ok && result?.success === true) return record(result.data)
    } catch { /* never expose raw URLs or server diagnostics */ }
    throw new HttpFailure(status)
  }
  const publicState = (state: AioStreamsState): AioStreamsState => ({ instance: state.instance, configured: state.configured, hasPassword: state.hasPassword, lastSyncedAt: state.lastSyncedAt })
  async function synced(patch: Partial<AioStreamsState>): Promise<AioStreamsState> {
    const result = deps.settings.update({ aiostreams: { ...patch, configured: true, hasPassword: true, lastSyncedAt: Date.now() } }).aiostreams
    await deps.settings.flush()
    return publicState(result)
  }
  async function install(instance: string, uuid: string, encrypted: string): Promise<void> {
    try {
      const addon = await deps.registry.installFromUrl(`${instance}/stremio/${encodeURIComponent(uuid)}/${encodeURIComponent(encrypted)}/manifest.json`, { replaceId: deps.settings.get().aiostreams.addonId })
      if (addon?.id) deps.settings.update({ aiostreams: { addonId: addon.id } })
    }
    catch { throw new Error('Configurazione AIOStreams salvata, ma non è stato possibile installare l’addon. Riprova.') }
  }
  function basic(uuid: string): string {
    const password = deps.secrets.get('aiostreams:password')
    if (!password) throw new Error('Password di AIOStreams non disponibile nell’archivio sicuro')
    return `Basic ${Buffer.from(`${uuid}:${password}`).toString('base64')}`
  }
  const secret = (key: SecretKey): string | null => deps.secrets.get(key)
  return {
    provision: (raw: unknown): Promise<AioStreamsState> => serialized(async () => {
      const exported = record(raw)
      const config = exported && 'metadata' in exported && 'config' in exported ? record(exported.config) : exported
      if (!config || !Object.keys(config).length) throw new Error('Il file non contiene una configurazione AIOStreams valida')
      const key = secret('debrid:alldebrid')
      if (!key) throw new Error(missingKey)
      const existing = deps.settings.get().aiostreams
      let instance = origin(existing.instance)
      const payload = injectKey(config, key)
      const uuid = secret('aiostreams:uuid')
      const storedEncrypted = secret('aiostreams:encryptedPassword')
      // The stored uuid only exists on the instance it was created on. An incomplete credential
      // tuple (password or encrypted password missing) cannot update the user: create a new one below.
      if (uuid && secret('aiostreams:password') && storedEncrypted && existing.configured && existing.provisionedInstance === instance) {
        try {
          await request(instance, 'PUT', { config: payload }, basic(uuid))
          const encrypted = storedEncrypted
          await install(instance, uuid, encrypted)
          return synced({ provisionedInstance: instance })
        } catch (error) {
          // The user no longer exists remotely (reset/expired): create a new one below.
          if (!(error instanceof HttpFailure) || (error.status !== 401 && error.status !== 404)) throw error
        }
      }
      const password = randomBytes(32).toString('base64url')
      const body = { config: payload, password }
      const create = async (target: string): Promise<{ uuid: string; encrypted: string }> => {
        const data = await request(target, 'POST', body)
        const created = text(data?.uuid)
        const encrypted = text(data?.encryptedPassword)
        if (!created || !encrypted || [created, encrypted].some((value) => value === '.' || value === '..')) throw fail()
        return { uuid: created, encrypted }
      }
      let result: Awaited<ReturnType<typeof create>>
      try { result = await create(instance) }
      catch (error) {
        if (instance !== DEFAULT) throw error
        instance = FALLBACK
        result = await create(instance)
      }
      await deps.secrets.set('aiostreams:password', password)
      await deps.secrets.set('aiostreams:encryptedPassword', result.encrypted)
      await deps.secrets.set('aiostreams:uuid', result.uuid)
      const state = await synced({ instance, provisionedInstance: instance })
      await install(instance, result.uuid, result.encrypted)
      await deps.settings.flush()
      return state
    }),
    refresh: (): Promise<void> => serialized(async () => {
      const state = deps.settings.get().aiostreams
      const uuid = secret('aiostreams:uuid')
      if (!uuid || !state.configured) return
      const instance = origin(state.provisionedInstance ?? state.instance)
      const auth = basic(uuid)
      const current = record((await request(instance, 'GET', undefined, auth))?.userData)
      if (!current) throw fail()
      await request(instance, 'PUT', { config: injectKey(current, secret('debrid:alldebrid')) }, auth)
      await synced({})
    })
  }
}
