import { LE_API_METHODS, LE_EVENT_NAMES, type LeApiMethod, type LeEventName, type WindowApi } from '@shared/ipc'
import type { AccountUser, LoginInput } from '@shared/account'
import type { SyncStatus } from '@shared/sync'
import type { PlayRequest } from '@shared/types'

let playerSession: PlayRequest | null = null
export const getWebPlayerSession = (): PlayRequest | null => playerSession

export function createWebApi(): WindowApi {
  const listeners = new Map<string, Set<(payload: never) => void>>()
  let source: EventSource | undefined
  const emit = (event: string, payload: unknown): void => {
    listeners.get(event)?.forEach((fn) => fn(payload as never))
  }
  const request = async (path: string, body?: unknown): Promise<unknown> => {
    const response = await fetch(path, {
      credentials: 'same-origin',
      keepalive: path === '/api/rpc/librarySaveProgress',
      ...(body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-LeStreaming': '1' }, body: JSON.stringify(body) })
    })
    if (response.status === 401) emit('auth:changed', { status: 'logged-out' })
    if (!response.ok) throw new Error(`Richiesta non riuscita (${response.status})`)
    return response.status === 204 ? undefined : response.json()
  }
  const status = async (): Promise<SyncStatus> => {
    try {
      // shortcut: the server has no health endpoint; any HTTP response proves connectivity until one is added.
      await fetch('/api/auth/me', { credentials: 'same-origin' }).then((r) => {
        if (r.status === 401) emit('auth:changed', { status: 'logged-out' })
      })
      return { phase: 'online', pending: 0, lastSyncAt: null }
    } catch { return { phase: 'offline', pending: 0, lastSyncAt: null } }
  }
  const local = {
    on(event: LeEventName, cb: (payload: never) => void): () => void {
      if (!listeners.has(event)) listeners.set(event, new Set())
      listeners.get(event)!.add(cb)
      if (!source && typeof EventSource !== 'undefined') {
        source = new EventSource('/api/events')
        source.onerror = () => { void request('/api/auth/me').catch(() => undefined) }
        for (const name of LE_EVENT_NAMES) source.addEventListener(name, (ev) => {
          try { emit(name, JSON.parse((ev as MessageEvent).data)) } catch { /* malformed event */ }
        })
      }
      return () => { listeners.get(event)?.delete(cb) }
    },
    async playerOpen(session: PlayRequest) { playerSession = session; window.location.hash = '#/watch' },
    async playerGetSession() { return playerSession },
    async playerClose() { playerSession = null; window.history.back() },
    async playerCommand() {},
    async authGetState() {
      try {
        const { user } = await request('/api/auth/me') as { user: AccountUser }
        return { status: 'logged-in', user, offline: false }
      } catch { return { status: 'logged-out' } }
    },
    async authLogin(input: LoginInput) {
      try {
        const { user, accountIsEmpty } = await request('/api/auth/login', { ...input, client: 'web' }) as { user: AccountUser; accountIsEmpty: boolean }
        return { ok: true, user, accountIsEmpty, hasLocalData: false }
      } catch (e) {
        return { ok: false, error: e instanceof TypeError ? 'server-unreachable' : 'invalid-credentials' }
      }
    },
    async authLogout() { await request('/api/auth/logout', {}); emit('auth:changed', { status: 'logged-out' }); return { ok: true } },
    async authFirstLoginChoice() {},
    syncGetStatus: status,
    syncNow: status,
    secretsListMasked: () => request('/api/secrets')
  }
  return new Proxy(local, {
    get(target, prop) {
      if (typeof prop !== 'string') return undefined
      if (prop in target) return target[prop as keyof typeof target]
      if (!LE_API_METHODS.includes(prop as LeApiMethod)) return undefined
      if (['dialogsOpenFile', 'addonsOpenTorrentioConfigurator', 'addonsProvisionAioStreams', 'addonsImportKeysFromAioMetadata', 'addonsFindAioStreamsExport'].includes(prop)) {
        return async () => { throw new Error('Questa funzione è disponibile solo sul computer.') }
      }
      return (...args: unknown[]) => request(`/api/rpc/${encodeURIComponent(prop)}`, { args })
    }
  }) as unknown as WindowApi
}
