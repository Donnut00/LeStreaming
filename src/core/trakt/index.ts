import type { TraktDeviceCode, TraktPollResult } from '@shared/types'
import type { MetaService, SettingsReader, TraktScrobbleService } from '../services'
import type { SecretStore } from '../store/secrets'
import { record, text } from '../streams/labels'

const AUTH = 'https://auth.trakt.tv'
const API = 'https://api.trakt.tv'
const tokenKeys = ['trakt:accessToken', 'trakt:refreshToken', 'trakt:tokenExpiresAt'] as const
const fail = (): Error => new Error('Impossibile comunicare con Trakt. Riprova.')
const positive = (value: unknown): number | undefined => typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined

export function createTrakt(deps: { settings: SettingsReader; secrets: SecretStore; meta: Pick<MetaService, 'resolveImdbId'>; fetcher?: typeof fetch; now?: () => number }): TraktScrobbleService & {
  start(): Promise<TraktDeviceCode>
  poll(code: string): Promise<TraktPollResult>
  logout(): Promise<void>
  /** A valid access token (refreshed when expired or within 60s of expiry), or null when not connected. */
  getAccessToken(): Promise<string | null>
} {
  const fetcher = deps.fetcher ?? fetch
  const now = deps.now ?? Date.now
  const clientId = (): string | undefined => deps.settings.get().keys.traktClientId?.trim() || undefined
  let attempt: { code: string; client: string; deadline: number; delay: number; next: number } | undefined
  let queue: Promise<unknown> = Promise.resolve()
  function serialized<T>(task: () => Promise<T>): Promise<T> {
    const next = queue.then(task)
    queue = next.catch(() => undefined)
    return next
  }
  async function send(origin: string, path: string, payload?: Record<string, unknown>, headers?: Record<string, string>): Promise<Response> {
    try {
      return await fetcher(origin + path, { method: payload ? 'POST' : 'GET', signal: AbortSignal.timeout(8_000), redirect: 'error', body: payload && JSON.stringify(payload), headers: { ...(payload ? { 'Content-Type': 'application/json' } : {}), ...headers } })
    } catch { throw fail() }
  }
  let authOrigin = AUTH
  async function sendAuth(path: string, payload: Record<string, unknown>, allowLegacy = false): Promise<Response> {
    // Legacy OAuth and the dedicated login host can differ by deployment.
    if (!allowLegacy || authOrigin === API) return send(authOrigin, path, payload)
    const response = await send(authOrigin, path, payload).catch(() => undefined)
    if (response && response.status !== 404) return response
    const fallback = await send(API, path, payload)
    if (fallback.ok) authOrigin = API
    return fallback
  }
  const authHeaders = (client: string, token: string): Record<string, string> => ({ 'trakt-api-version': '2', 'trakt-api-key': client, Authorization: `Bearer ${token}` })
  const secretBody = (): Record<string, string> => {
    const secret = deps.secrets.get('trakt:clientSecret')
    return secret ? { client_secret: secret } : {}
  }
  async function json(response: Response): Promise<Record<string, unknown> | undefined> {
    return record(await response.json().catch(() => undefined))
  }
  async function storeTokens(response: Response): Promise<string> {
    const body = await json(response)
    const access = text(body?.access_token)
    const refresh = text(body?.refresh_token)
    const lifetime = positive(body?.expires_in)
    if (!access || !refresh || !lifetime) throw fail()
    await deps.secrets.set(tokenKeys[1], refresh)
    await deps.secrets.set(tokenKeys[2], String((positive(body?.created_at) ?? now() / 1000) * 1000 + lifetime * 1000))
    await deps.secrets.set(tokenKeys[0], access)
    return access
  }
  async function accessToken(client: string, force = false): Promise<string | null> {
    const access = deps.secrets.get(tokenKeys[0])
    if (!access) return null
    const expiry = Number(deps.secrets.get(tokenKeys[2]))
    if (!force && (!expiry || expiry - 60_000 > now())) return access
    const refresh = deps.secrets.get(tokenKeys[1])
    if (!refresh) return null
    const response = await sendAuth('/oauth/token', { refresh_token: refresh, client_id: client, grant_type: 'refresh_token', ...secretBody() }, true)
    if (response.ok) return storeTokens(response)
    // The refresh token was revoked/expired: drop the session so the UI shows "not connected".
    if (response.status === 400 || response.status === 401) for (const key of tokenKeys) await deps.secrets.clear(key)
    return null
  }
  return {
    start: () => serialized(async () => {
      const client = clientId()
      if (!client) throw new Error('Inserisci l’ID client di Trakt in Impostazioni')
      const response = await sendAuth('/oauth/device/code', { client_id: client }, true)
      const body = response.ok ? await json(response) : undefined
      const deviceCode = text(body?.device_code)
      const userCode = text(body?.user_code)
      const verificationUrl = text(body?.verification_url)
      const expiresIn = positive(body?.expires_in)
      const interval = positive(body?.interval)
      if (!deviceCode || !userCode || !verificationUrl || !expiresIn || !interval || !/^https:\/\/(?:[a-z0-9-]+\.)?trakt\.tv\//i.test(verificationUrl)) throw fail()
      const time = now()
      attempt = { code: deviceCode, client, deadline: time + expiresIn * 1000, delay: interval * 1000, next: time + interval * 1000 }
      return { deviceCode, userCode, verificationUrl, expiresIn, interval }
    }),
    poll: (code) => serialized(async () => {
      const active = attempt
      if (!active || active.code !== code) return { status: 'expired' }
      if (active.deadline <= now() || clientId() !== active.client) {
        attempt = undefined
        return { status: 'expired' }
      }
      if (active.next > now()) return { status: 'pending' }
      active.next = now() + active.delay
      const response = await sendAuth('/oauth/device/token', { code, client_id: active.client, ...secretBody() })
      if (response.ok) {
        const token = await storeTokens(response)
        attempt = undefined
        const user = await send(API, '/users/settings', undefined, authHeaders(active.client, token)).then((r) => r.ok ? json(r) : undefined).catch(() => undefined)
        return { status: 'authorized', username: text(record(user?.user)?.username) }
      }
      if (response.status === 429) {
        active.delay += 5_000
        active.next = now() + active.delay
        return { status: 'pending' }
      }
      if (response.status === 400) return { status: 'pending' }
      attempt = undefined
      if (response.status === 410 || response.status === 404) return { status: 'expired' }
      if (response.status === 418) return { status: 'denied' }
      throw fail()
    }),
    getAccessToken: () => serialized(async () => {
      const client = clientId()
      return client ? accessToken(client) : deps.secrets.get(tokenKeys[0])
    }),
    logout: () => serialized(async () => {
      attempt = undefined
      for (const key of tokenKeys) await deps.secrets.clear(key)
    }),
    scrobble: (action, request, progressPct) => serialized(async () => {
      const client = clientId()
      if (!client || !Number.isFinite(progressPct)) return
      try {
        const token = await accessToken(client)
        if (!token) return
        const imdb = /^tt\d+$/.test(request.metaId) ? request.metaId : await deps.meta.resolveImdbId(request.type, request.metaId)
        if (!imdb) return
        const ids = { imdb }
        const progress = Math.max(0, Math.min(100, progressPct))
        const suffix = /:(\d+):(\d+)$/.exec(request.videoId)
        const season = request.episode?.season ?? (suffix ? Number(suffix[1]) : undefined)
        const number = request.episode?.episode ?? (suffix ? Number(suffix[2]) : undefined)
        if (request.type === 'series' && (season === undefined || number === undefined)) return
        const body = request.type === 'movie' ? { movie: { ids }, progress } : { show: { ids }, episode: { season, number }, progress }
        const path = `/scrobble/${action}`
        const response = await send(API, path, body, authHeaders(client, token))
        if (response.status === 401) {
          const renewed = await accessToken(client, true)
          if (renewed) await send(API, path, body, authHeaders(client, renewed))
        }
      } catch { /* account synchronization cannot interrupt playback */ }
    })
  }
}
