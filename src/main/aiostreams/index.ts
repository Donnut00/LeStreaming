import { randomBytes } from 'node:crypto'
import type { AioStreamsState } from '@shared/types'
import type { AddonRegistryService } from '../services'
import type { SettingsStore } from '../store/settings'
import type { SecretStore } from '../store/secrets'
import { missingKey } from '../debrid/verify'
import { record, text } from '../streams/labels'

const DEFAULT = 'https://aiostreams.elfhosted.com'
const FALLBACK = 'https://aiostreams.viren070.me'
type Config = Record<string, unknown>

function injectKey(config: Config, key: string | null): Config {
  const services = Array.isArray(config.services) ? config.services.filter((entry) => record(entry)?.id !== 'alldebrid') : []
  return { ...config, services: [...services, { id: 'alldebrid', enabled: !!key, credentials: key ? { apiKey: key } : {} }] }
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
    try {
      const response = await fetcher(`${instance}/api/v1/user`, {
        method, signal: AbortSignal.timeout(15_000), redirect: 'error',
        headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(auth ? { Authorization: auth } : {}) },
        body: body && JSON.stringify(body)
      })
      if (response.status === 204) return undefined
      const result = record(await response.json())
      if (response.ok && result?.success === true) return record(result.data)
    } catch { /* never expose raw URLs or server diagnostics */ }
    throw fail()
  }
  async function synced(state: AioStreamsState): Promise<AioStreamsState> {
    const result = deps.settings.update({ aiostreams: { ...state, hasPassword: true, lastSyncedAt: Date.now() } }).aiostreams
    await deps.settings.flush()
    return result
  }
  async function install(instance: string, uuid: string, encrypted: string): Promise<void> {
    try { await deps.registry.installFromUrl(`${instance}/stremio/${encodeURIComponent(uuid)}/${encodeURIComponent(encrypted)}/manifest.json`) }
    catch { throw new Error('Configurazione AIOStreams salvata, ma non è stato possibile installare l’addon. Riprova.') }
  }
  function basic(uuid: string): string {
    const password = deps.secrets.get('aiostreams:password')
    if (!password) throw new Error('Password di AIOStreams non disponibile nell’archivio sicuro')
    return `Basic ${Buffer.from(`${uuid}:${password}`).toString('base64')}`
  }
  return {
    provision: (raw: unknown): Promise<AioStreamsState> => serialized(async () => {
      const exported = record(raw)
      const config = exported && 'metadata' in exported && 'config' in exported ? record(exported.config) : exported
      if (!config || !Object.keys(config).length) throw new Error('Il file non contiene una configurazione AIOStreams valida')
      const key = deps.secrets.get('debrid:alldebrid')
      if (!key) throw new Error(missingKey)
      const existing = deps.settings.get().aiostreams
      let instance = origin(existing.instance)
      const payload = injectKey(config, key)
      if (existing.uuid) {
        await request(instance, 'PUT', { config: payload }, basic(existing.uuid))
        const encrypted = deps.secrets.get('aiostreams:encryptedPassword')
        if (!encrypted) throw new Error('Configurazione AIOStreams non disponibile nell’archivio sicuro')
        await install(instance, existing.uuid, encrypted)
        return synced(existing)
      }
      const password = randomBytes(32).toString('base64url')
      const body = { config: payload, password }
      const create = async (target: string): Promise<{ uuid: string; encrypted: string }> => {
        const data = await request(target, 'POST', body)
        const uuid = text(data?.uuid)
        const encrypted = text(data?.encryptedPassword)
        if (!uuid || !encrypted || [uuid, encrypted].some((value) => value === '.' || value === '..')) throw fail()
        return { uuid, encrypted }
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
      const state = await synced({ instance, uuid: result.uuid, hasPassword: true })
      await install(instance, result.uuid, result.encrypted)
      return state
    }),
    refresh: (): Promise<void> => serialized(async () => {
      const state = deps.settings.get().aiostreams
      if (!state.uuid) return
      const instance = origin(state.instance)
      const auth = basic(state.uuid)
      const current = record((await request(instance, 'GET', undefined, auth))?.userData)
      if (!current) throw fail()
      await request(instance, 'PUT', { config: injectKey(current, deps.secrets.get('debrid:alldebrid')) }, auth)
      await synced(state)
    })
  }
}
