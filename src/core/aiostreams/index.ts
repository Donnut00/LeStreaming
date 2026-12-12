import { randomBytes } from 'node:crypto'
import type { AioStreamsState, SecretKey } from '@shared/types'
import type { AddonRegistryService } from '../services'
import type { SettingsStore } from '../store/settings'
import type { SecretStore } from '../store/secrets'
import { missingKey } from '../debrid/verify'
import { record, text } from '../streams/labels'

const DEFAULT = 'https://aiostreamsfortheweebsstable.midnightignite.me'
const ELFHOSTED = 'https://aiostreams.elfhosted.com'
const FALLBACK = ELFHOSTED
export const AIOSTREAMS_ALLOWED_ORIGINS = [DEFAULT, ELFHOSTED] as const
type Config = Record<string, unknown>

/** True when an existing ElfHosted install dropped Torrentio and should move to the default instance. */
export function shouldMigrateAioStreams(state: Pick<AioStreamsState, 'configured' | 'instance' | 'provisionedInstance' | 'skippedPresets'>): boolean {
  const current = state.provisionedInstance ?? state.instance
  return state.configured && current === ELFHOSTED && (state.skippedPresets ?? []).some((name) => /torrentio/i.test(name))
}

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

function applySourceSettings(config: Config, includeUncached: boolean): Config {
  return includeUncached ? { ...config, excludeUncached: false } : config
}

class HttpFailure extends Error {
  constructor(readonly status: number | undefined, readonly code?: string, readonly detail?: string) {
    super(detail
      ? `Impossibile sincronizzare AIOStreams. Il server risponde: ${detail}`
      : 'Impossibile sincronizzare AIOStreams. Controlla l’istanza e riprova.')
  }
}

type Preset = { type?: unknown; enabled?: unknown; options?: { name?: unknown } }
const presetName = (preset: Preset): string => String(preset.options?.name ?? preset.type ?? '')

/** Disabled presets are still validated by the server and fail on secrets stripped from exports: drop them. */
export function dropDisabledPresets(config: Config): Config {
  if (!Array.isArray(config.presets)) return config
  return { ...config, presets: (config.presets as Preset[]).filter((preset) => preset?.enabled !== false) }
}

/**
 * Maps a USER_INVALID_CONFIG message to the enabled preset the instance refuses
 * ('Addon Torrentio AD is disabled: Private instances only', "option ... in preset 'AI Search' is invalid").
 */
export function rejectedPreset(config: Config, message: string): string | null {
  const presets = Array.isArray(config.presets) ? (config.presets as Preset[]) : []
  const quoted = /in preset '([^']+)'/i.exec(message)?.[1]
  const disabled = /Addon (.+?) is disabled/i.exec(message)?.[1]
  const target = (quoted ?? disabled ?? '').toLowerCase()
  if (!target) return null
  const match = presets.find((preset) => presetName(preset).toLowerCase() === target)
    ?? presets.find((preset) => { const name = presetName(preset).toLowerCase(); return !!name && target.startsWith(name) })
  return match ? presetName(match) : null
}

export function withoutPreset(config: Config, name: string): Config {
  const presets = Array.isArray(config.presets) ? (config.presets as Preset[]) : []
  return { ...config, presets: presets.filter((preset) => presetName(preset) !== name) }
}

const MAX_PRUNE = 6
const redactUrls = (value: string): string => value.replace(/https?:\/\/\S+/g, '***').slice(0, 300)

/** Moves a legacy plaintext `settings.aiostreams.uuid` into the SecretStore (idempotent). */
export async function migrateLegacyAioUuid(settings: Pick<SettingsStore, 'peekLegacyAioUuid' | 'clearLegacyAioUuid' | 'update' | 'flush' | 'get'>, secrets: Pick<SecretStore, 'set'>): Promise<void> {
  const uuid = settings.peekLegacyAioUuid()
  if (!uuid) return
  await secrets.set('aiostreams:uuid', uuid) // throws (legacy uuid kept) when the secret store is unavailable
  settings.update({ aiostreams: { configured: true, provisionedInstance: settings.get().aiostreams.instance } })
  settings.clearLegacyAioUuid()
  await settings.flush()
}

export function createAioStreams(deps: { settings: SettingsStore; secrets: SecretStore; registry: Pick<AddonRegistryService, 'installFromUrl'>; fetcher?: typeof fetch; allowedOrigins?: readonly string[] }) {
  const fail = (): Error => new Error('Impossibile sincronizzare AIOStreams. Controlla l’istanza e riprova.')
  const fetcher = deps.fetcher ?? fetch
  const allowed = deps.allowedOrigins ? new Set(deps.allowedOrigins) : null
  let queue: Promise<unknown> = Promise.resolve()
  function serialized<T>(task: () => Promise<T>): Promise<T> {
    const next = queue.then(task)
    queue = next.catch(() => undefined)
    return next
  }
  function origin(value: string): string {
    let parsed: URL | undefined
    try {
      const url = new URL(value)
      if (url.protocol === 'https:' && !url.username && !url.password && url.pathname === '/' && !url.search && !url.hash) parsed = url
    } catch { /* malformed configured instance */ }
    if (!parsed) throw new Error('Inserisci l’indirizzo HTTPS dell’istanza AIOStreams')
    if (allowed && !allowed.has(parsed.origin)) throw new Error('Istanza AIOStreams non consentita')
    return parsed.origin
  }
  async function request(instance: string, method: 'POST' | 'PUT' | 'GET' | 'DELETE', body?: Config, auth?: string): Promise<Config | undefined> {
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
      const error = record(result?.error)
      const code = text(error?.code)
      const message = text(error?.message)
      throw new HttpFailure(status, code ?? undefined, message ? redactUrls(message) : undefined)
    } catch (error) {
      if (error instanceof HttpFailure) throw error
      /* network/parse failure: never expose raw URLs */
    }
    throw new HttpFailure(status)
  }
  /** Sends the config, removing presets the instance refuses (stripped secrets, instance-disabled addons). */
  async function sendPruning<T>(config: Config, send: (config: Config) => Promise<T>): Promise<{ result: T; skipped: string[] }> {
    let current = dropDisabledPresets(config)
    const skipped: string[] = []
    for (let attempt = 0; ; attempt++) {
      try { return { result: await send(current), skipped } }
      catch (error) {
        const name = error instanceof HttpFailure && error.code === 'USER_INVALID_CONFIG' && error.detail ? rejectedPreset(current, error.detail) : null
        if (!name || attempt >= MAX_PRUNE) throw error
        skipped.push(name)
        current = withoutPreset(current, name)
      }
    }
  }
  const publicState = (state: AioStreamsState): AioStreamsState => ({ instance: state.instance, configured: state.configured, hasPassword: state.hasPassword, lastSyncedAt: state.lastSyncedAt, skippedPresets: state.skippedPresets })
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
  const basicHeader = (uuid: string, password: string): string => `Basic ${Buffer.from(`${uuid}:${password}`).toString('base64')}`
  function basic(uuid: string): string {
    const password = deps.secrets.get('aiostreams:password')
    if (!password) throw new Error('Password di AIOStreams non disponibile nell’archivio sicuro')
    return basicHeader(uuid, password)
  }
  const secret = (key: SecretKey): string | null => deps.secrets.get(key)
  async function runProvision(raw: unknown): Promise<AioStreamsState> {
      const exported = record(raw)
      const config = exported && 'metadata' in exported && 'config' in exported ? record(exported.config) : exported
      if (!config || !Object.keys(config).length) throw new Error('Il file non contiene una configurazione AIOStreams valida')
      const key = secret('debrid:alldebrid')
      if (!key) throw new Error(missingKey)
      const existing = deps.settings.get().aiostreams
      const migrating = shouldMigrateAioStreams(existing)
      let instance = migrating ? DEFAULT : origin(existing.instance)
      const payload = applySourceSettings(injectKey(config, key), deps.settings.get().sources.includeUncached)
      const uuid = secret('aiostreams:uuid')
      const oldPassword = secret('aiostreams:password')
      const storedEncrypted = secret('aiostreams:encryptedPassword')
      const oldInstance = existing.provisionedInstance ?? existing.instance
      // The stored uuid only exists on the instance it was created on. An incomplete credential
      // tuple (password or encrypted password missing) cannot update the user: create a new one below.
      if (uuid && oldPassword && storedEncrypted && existing.configured && existing.provisionedInstance === instance) {
        try {
          const auth = basic(uuid)
          const { skipped } = await sendPruning(payload, (config) => request(instance, 'PUT', { config }, auth))
          const encrypted = storedEncrypted
          await install(instance, uuid, encrypted)
          return synced({ provisionedInstance: instance, skippedPresets: skipped })
        } catch (error) {
          // The user no longer exists remotely (reset/expired): create a new one below.
          if (!(error instanceof HttpFailure) || (error.status !== 401 && error.status !== 404)) throw error
        }
      }
      const password = randomBytes(32).toString('base64url')
      const create = async (target: string): Promise<{ uuid: string; encrypted: string; skipped: string[] }> => {
        const { result: data, skipped } = await sendPruning(payload, (config) => request(target, 'POST', { config, password }))
        const created = text(data?.uuid)
        const encrypted = text(data?.encryptedPassword)
        if (!created || !encrypted || [created, encrypted].some((value) => value === '.' || value === '..')) throw fail()
        return { uuid: created, encrypted, skipped }
      }
      let result: Awaited<ReturnType<typeof create>>
      try { result = await create(instance) }
      catch (error) {
        // Fall back to ElfHosted only when the default instance is unreachable or refuses creation, not on config validation errors.
        if (instance !== DEFAULT || (error instanceof HttpFailure && error.code === 'USER_INVALID_CONFIG')) throw error
        instance = FALLBACK
        result = await create(instance)
      }
      await deps.secrets.set('aiostreams:password', password)
      await deps.secrets.set('aiostreams:encryptedPassword', result.encrypted)
      await deps.secrets.set('aiostreams:uuid', result.uuid)
      const state = await synced({ instance, provisionedInstance: instance, skippedPresets: result.skipped })
      await install(instance, result.uuid, result.encrypted)
      await deps.settings.flush()
      if (migrating && uuid && oldPassword && oldInstance !== instance) {
        await request(origin(oldInstance), 'DELETE', undefined, basicHeader(uuid, oldPassword)).catch(() => undefined)
      }
      return state
  }
  return {
    provision: (raw: unknown): Promise<AioStreamsState> => serialized(() => runProvision(raw)),
    migrate: (storedConfig?: unknown): Promise<AioStreamsState | null> => serialized(async () => {
      if (!storedConfig || !shouldMigrateAioStreams(deps.settings.get().aiostreams)) return null
      try { return await runProvision(storedConfig) }
      catch { return null }
    }),
    refresh: (): Promise<void> => serialized(async () => {
      const state = deps.settings.get().aiostreams
      const uuid = secret('aiostreams:uuid')
      if (!uuid || !state.configured) return
      const instance = origin(state.provisionedInstance ?? state.instance)
      const auth = basic(uuid)
      const current = record((await request(instance, 'GET', undefined, auth))?.userData)
      if (!current) throw fail()
      const payload = applySourceSettings(injectKey(current, secret('debrid:alldebrid')), deps.settings.get().sources.includeUncached)
      const { skipped } = await sendPruning(payload, (config) => request(instance, 'PUT', { config }, auth))
      await synced(skipped.length ? { skippedPresets: skipped } : {})
    })
  }
}
