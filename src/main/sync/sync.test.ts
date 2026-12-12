import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AccountUser } from '@shared/account'
import type { LeEventName, LeEvents } from '@shared/ipc'
import type { PullResponse, PushOp, PushResponse, SyncRecord } from '@shared/sync'
import type { InstalledAddon } from '@shared/types'
import type { SecretCrypto } from '@core/store/secrets'
import { createSyncEngine, type SyncEngine } from './engine'
import { createSyncedStores, type SyncedStores } from './stores'

const fakeCrypto: SecretCrypto = {
  isAvailable: () => true,
  encrypt: (plain) => `enc:${Buffer.from(plain, 'utf8').toString('base64')}`,
  decrypt: (cipher) => {
    if (!cipher.startsWith('enc:')) throw new Error('bad cipher')
    return Buffer.from(cipher.slice(4), 'base64').toString('utf8')
  }
}

interface FakeServerState {
  online: boolean
  statusOverride: number | null
  user: AccountUser
  password: string
  tokens: Set<string>
  versionSeq: number
  records: Map<string, SyncRecord>
  appliedOps: Set<string>
  conflicts: Array<{ collection: string; key: string; losingValue: unknown; losingClientUpdatedAt: number }>
  secrets: Map<string, { value: string; updatedAt: number }>
  receivedPushBatches: PushOp[][]
  logoutCount: number
}

function createFakeServer(initial?: { records?: SyncRecord[]; secrets?: Record<string, string> }) {
  const state: FakeServerState = {
    online: true,
    statusOverride: null,
    user: { id: 'u-1', username: 'mario', displayName: 'Mario Rossi' },
    password: 'test-password-123',
    tokens: new Set(),
    versionSeq: 0,
    records: new Map(),
    appliedOps: new Set(),
    conflicts: [],
    secrets: new Map(),
    receivedPushBatches: [],
    logoutCount: 0
  }
  for (const rec of initial?.records ?? []) {
    state.versionSeq = Math.max(state.versionSeq, rec.version)
    state.records.set(`${rec.collection}\0${rec.key}`, structuredClone(rec))
  }
  for (const [k, v] of Object.entries(initial?.secrets ?? {})) {
    state.secrets.set(k, { value: v, updatedAt: Date.now() })
  }

  const checkAuth = (init?: RequestInit): Response | null => {
    const headers = new Headers(init?.headers)
    const auth = headers.get('authorization') ?? ''
    const m = auth.match(/^Bearer (\S+)$/i)
    if (!m || !state.tokens.has(m[1])) return new Response(null, { status: 401 })
    return null
  }

  const fetchImpl: typeof fetch = async (input, init) => {
    if (!state.online) throw new TypeError('fetch failed: network offline')
    if (state.statusOverride !== null) return new Response(null, { status: state.statusOverride })
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    const method = (init?.method ?? 'GET').toUpperCase()
    const path = url.pathname

    if (method === 'POST' && path === '/api/auth/login') {
      const body = JSON.parse(String(init?.body ?? '{}')) as { username?: string; password?: string; client?: string }
      if (body.username !== state.user.username || body.password !== state.password) {
        return new Response(null, { status: 401 })
      }
      const token = `tok-${state.tokens.size + 1}-${Math.random().toString(36).slice(2)}`
      state.tokens.add(token)
      return Response.json({
        user: state.user,
        accountIsEmpty: state.records.size === 0,
        ...(body.client === 'desktop' ? { token } : {})
      })
    }

    const unauth = checkAuth(init)
    if (unauth) return unauth

    if (method === 'GET' && path === '/api/auth/me') {
      return Response.json({ user: state.user })
    }
    if (path === '/api/account/avatar') {
      if (method !== 'GET') state.user = { ...state.user, avatarVersion: method === 'PUT' ? (state.user.avatarVersion ?? 0) + 1 : 0 }
      return method === 'GET' ? new Response(new Uint8Array([1, 2, 3])) : new Response(null, { status: 204 })
    }
    if (method === 'POST' && path === '/api/auth/password') {
      return JSON.parse(String(init?.body)).currentPassword === state.password
        ? new Response(null, { status: 204 })
        : Response.json({ error: 'current-password-wrong' }, { status: 400 })
    }
    if (method === 'POST' && path === '/api/auth/logout') {
      const token = (new Headers(init?.headers).get('authorization') ?? '').slice(7)
      state.tokens.delete(token)
      state.logoutCount++
      return new Response(null, { status: 204 })
    }
    if (method === 'GET' && path === '/api/secrets/plain') {
      return Response.json(Object.fromEntries([...state.secrets.entries()].map(([k, v]) => [k, v.value])))
    }
    if (method === 'GET' && path === '/api/secrets') {
      return Response.json([...state.secrets.entries()].map(([name, v]) => ({
        name,
        masked: v.value.length > 4 ? `••••${v.value.slice(-4)}` : '••••',
        updatedAt: v.updatedAt
      })))
    }
    if (path.startsWith('/api/secrets/')) {
      const name = decodeURIComponent(path.slice('/api/secrets/'.length))
      if (method === 'PUT') {
        const { value } = JSON.parse(String(init?.body ?? '{}')) as { value: string }
        state.secrets.set(name, { value, updatedAt: Date.now() })
        return new Response(null, { status: 204 })
      }
      if (method === 'DELETE') {
        state.secrets.delete(name)
        return new Response(null, { status: 204 })
      }
    }
    if (method === 'POST' && path === '/api/sync/push') {
      const { ops } = JSON.parse(String(init?.body ?? '{}')) as { ops: PushOp[] }
      state.receivedPushBatches.push(structuredClone(ops))
      const results: PushResponse['results'] = []
      for (const op of ops) {
        const id = `${op.collection}\0${op.key}`
        const existing = state.records.get(id)
        if (state.appliedOps.has(op.opId)) {
          results.push({ opId: op.opId, status: 'duplicate', record: structuredClone(existing!) })
          continue
        }
        state.appliedOps.add(op.opId)
        const wins = !existing || op.clientUpdatedAt > existing.clientUpdatedAt
        if (existing) {
          state.conflicts.push({
            collection: op.collection,
            key: op.key,
            losingValue: wins ? existing.value : op.value,
            losingClientUpdatedAt: wins ? existing.clientUpdatedAt : op.clientUpdatedAt
          })
        }
        if (!wins) {
          results.push({ opId: op.opId, status: 'superseded', record: structuredClone(existing!) })
          continue
        }
        const rec: SyncRecord = {
          collection: op.collection,
          key: op.key,
          value: op.value,
          deleted: op.value === null,
          version: ++state.versionSeq,
          clientUpdatedAt: op.clientUpdatedAt,
          updatedAt: Date.now()
        }
        state.records.set(id, rec)
        results.push({ opId: op.opId, status: 'applied', record: structuredClone(rec) })
      }
      return Response.json({ results, cursor: state.versionSeq } satisfies PushResponse)
    }
    if (method === 'GET' && path === '/api/sync/pull') {
      const since = Number(url.searchParams.get('since') ?? '0')
      const limit = Number(url.searchParams.get('limit') ?? '500')
      const matching = [...state.records.values()]
        .filter((r) => r.version > since)
        .sort((a, b) => a.version - b.version)
      const page = matching.slice(0, limit)
      const resp: PullResponse = {
        records: structuredClone(page),
        cursor: page.at(-1)?.version ?? since,
        more: matching.length > limit
      }
      return Response.json(resp)
    }
    return new Response(null, { status: 404 })
  }

  return { state, fetch: fetchImpl }
}

interface DeviceHarness {
  dir: string
  stores: SyncedStores
  engine: SyncEngine
  events: Array<{ event: LeEventName; payload: unknown }>
  dispose(): Promise<void>
}

function createDevice(
  dir: string,
  serverFetch: typeof fetch,
  opts?: { now?: () => number; random?: () => number }
): DeviceHarness {
  const events: Array<{ event: LeEventName; payload: unknown }> = []
  let engineRef: SyncEngine | null = null
  const stores = createSyncedStores({
    userDataDir: dir,
    crypto: fakeCrypto,
    debounceMs: 0,
    shouldEnqueue: () => engineRef?.shouldEnqueue() ?? false,
    onLocalChange: (diffs, secrets) => engineRef?.enqueueLocalChange(diffs, secrets)
  })
  const engine = createSyncEngine({
    userDataDir: dir,
    crypto: fakeCrypto,
    stores,
    fetcher: serverFetch,
    apiUrl: 'https://sync.test/api',
    now: opts?.now,
    random: opts?.random,
    emit: <E extends LeEventName>(event: E, payload: LeEvents[E]) => {
      events.push({ event, payload })
    }
  })
  engineRef = engine
  return {
    dir,
    stores,
    engine,
    events,
    async dispose() {
      engine.stop()
      await engine.flush()
      await stores.flush()
    }
  }
}

const sampleAddon = (id: string, manifestUrl: string): InstalledAddon => ({
  id,
  manifestUrl,
  manifest: { id, name: id, version: '1.0.0', types: ['movie'], resources: ['stream'], catalogs: [] },
  enabled: true,
  kind: 'stremio',
  order: 0,
  configurable: false
})

describe('desktop offline-first sync engine', () => {
  const dirs: string[] = []
  const makeDir = (): string => {
    const d = mkdtempSync(join(tmpdir(), 'ls-sync-'))
    dirs.push(d)
    return d
  }

  beforeEach(() => {
    vi.useRealTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
    while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true })
  })

  it('queues offline edits in order and syncs them on reconnect with cursor advancing', async () => {
    const server = createFakeServer()
    const dev = createDevice(makeDir(), server.fetch)
    try {
      const login = await dev.engine.authLogin({ username: 'mario', password: 'test-password-123' })
      expect(login.ok).toBe(true)
      await dev.engine.syncNow()

      server.state.online = false
      dev.stores.settings.update({ player: { volume: 60 } })
      dev.stores.settings.update({ player: { volume: 45 } })
      dev.stores.libraryStore.update((lib) => ({
        ...lib,
        watched: { ...lib.watched, tt1: { metaId: 'tt1', videoId: 'tt1', watchedAt: 1000 } }
      }))

      const offlineStatus = await dev.engine.syncNow()
      expect(offlineStatus.phase).toBe('offline')
      expect(offlineStatus.pending).toBeGreaterThanOrEqual(3)

      server.state.online = true
      const synced = await dev.engine.syncNow()
      expect(synced.phase).toBe('online')
      expect(synced.pending).toBe(0)
      expect(synced.lastSyncAt).not.toBeNull()

      const sentOps = server.state.receivedPushBatches.flat()
      const volOps = sentOps.filter((o) => o.collection === 'settings' && o.key === 'player.volume')
      expect(volOps.map((o) => o.value)).toEqual([60, 45])
      expect(server.state.records.get('settings\0player.volume')?.value).toBe(45)
      expect(server.state.records.get('watched\0tt1')?.value).toMatchObject({ videoId: 'tt1' })
      expect(server.state.versionSeq).toBeGreaterThan(0)
    } finally {
      await dev.dispose()
    }
  })

  it('persists outbox across app restart and sends pending ops after reopen', async () => {
    const server = createFakeServer()
    const dir = makeDir()
    const first = createDevice(dir, server.fetch)
    await first.engine.authLogin({ username: 'mario', password: 'test-password-123' })
    await first.engine.syncNow()

    server.state.online = false
    first.stores.settings.update({ ui: { textSize: 'xlarge' } })
    await first.dispose()

    expect(server.state.records.get('settings\0ui.textSize')).toBeUndefined()

    // Reopen app while server is back online
    server.state.online = true
    const reopened = createDevice(dir, server.fetch)
    try {
      const status = await reopened.engine.syncNow()
      expect(status.phase).toBe('online')
      expect(status.pending).toBe(0)
      expect(server.state.records.get('settings\0ui.textSize')?.value).toBe('xlarge')
    } finally {
      await reopened.dispose()
    }
  })

  it('resolves same-field conflict via LWW and merges different library items across two devices', async () => {
    const server = createFakeServer()
    let clockA = 10_000
    let clockB = 20_000
    const devA = createDevice(makeDir(), server.fetch, { now: () => ++clockA })
    const devB = createDevice(makeDir(), server.fetch, { now: () => ++clockB })
    try {
      await devA.engine.authLogin({ username: 'mario', password: 'test-password-123' })
      await devB.engine.authLogin({ username: 'mario', password: 'test-password-123' })
      await devA.engine.syncNow()
      await devB.engine.syncNow()

      // Device B edits volume later (20_001) and adds movie ttB; pushes first
      devB.stores.settings.update({ player: { volume: 80 } })
      devB.stores.libraryStore.update((lib) => ({
        ...lib,
        watched: { ...lib.watched, ttB: { metaId: 'ttB', videoId: 'ttB', watchedAt: 20_002 } }
      }))
      await devB.engine.syncNow()

      // Device A edits same field earlier (10_001) and adds movie ttA
      devA.events.length = 0
      devA.stores.settings.update({ player: { volume: 30 } })
      devA.stores.libraryStore.update((lib) => ({
        ...lib,
        watched: { ...lib.watched, ttA: { metaId: 'ttA', videoId: 'ttA', watchedAt: 10_002 } }
      }))
      await devA.engine.syncNow()

      // Device A loses volume LWW -> locally replaced with 80; keeps both ttA and ttB
      expect(devA.stores.settings.get().player.volume).toBe(80)
      expect(Object.keys(devA.stores.libraryStore.get().watched).sort()).toEqual(['ttA', 'ttB'])
      // Conflict recorded on server (nothing lost)
      expect(server.state.conflicts.some((c) => c.key === 'player.volume' && c.losingValue === 30)).toBe(true)
      // Device B pulls ttA
      await devB.engine.syncNow()
      expect(Object.keys(devB.stores.libraryStore.get().watched).sort()).toEqual(['ttA', 'ttB'])
      // One settings:changed event emitted for superseded replacement (no storm)
      expect(devA.events.filter((e) => e.event === 'settings:changed')).toHaveLength(1)
    } finally {
      await devA.dispose()
      await devB.dispose()
    }
  })

  it('caps exponential backoff at 5 minutes across hours offline and succeeds when server returns', async () => {
    vi.useFakeTimers()
    const server = createFakeServer()
    const dev = createDevice(makeDir(), server.fetch, { random: () => 0.5 })
    try {
      await dev.engine.authLogin({ username: 'mario', password: 'test-password-123' })
      await dev.engine.syncNow()

      server.state.online = false
      const attempts: number[] = []
      const origFetch = server.fetch
      const spiedFetch: typeof fetch = async (input, init) => {
        attempts.push(Date.now())
        return origFetch(input, init)
      }
      dev.engine.setFetcherForTest(spiedFetch)

      dev.stores.settings.update({ player: { hdr: false } })
      // Trigger initial debounced push (300ms)
      await vi.advanceTimersByTimeAsync(350)
      await dev.engine.syncNow() // The journal waits for real filesystem I/O before sending.
      expect(dev.engine.syncGetStatus().phase).toBe('offline')

      // Advance 2 hours while server is down
      await vi.advanceTimersByTimeAsync(2 * 60 * 60 * 1000)
      // Check consecutive intervals cap at 5 min (300_000 ms)
      expect(attempts.length).toBeGreaterThan(20)
      const gaps = attempts.slice(1).map((t, i) => t - attempts[i])
      expect(gaps[0]).toBe(5_000)
      expect(gaps[1]).toBe(10_000)
      expect(Math.max(...gaps)).toBeLessThanOrEqual(300_000)
      expect(gaps.at(-1)).toBe(300_000)

      // Server comes back
      const beforeReturn = attempts.length
      server.state.online = true
      await vi.advanceTimersByTimeAsync(300_000)
      // Backoff timer itself fired the retry; await the in-flight syncChain (real fs writes)
      expect(attempts.length).toBeGreaterThan(beforeReturn)
      await dev.engine.syncNow()
      expect(dev.engine.syncGetStatus().phase).toBe('online')
      expect(dev.engine.syncGetStatus().pending).toBe(0)
      expect(server.state.records.get('settings\0player.hdr')?.value).toBe(false)
    } finally {
      await dev.dispose()
    }
  })

  it('caches the avatar for offline use, refuses account actions offline and maps password errors', async () => {
    const server = createFakeServer()
    const dev = createDevice(makeDir(), server.fetch)
    try {
      await dev.engine.authLogin({ username: 'mario', password: 'test-password-123' })
      expect(await dev.engine.accountSetAvatar(new Uint8Array([9]), 'image/png')).toEqual({ ok: true })
      server.state.online = false
      const offline = await dev.engine.authGetState()
      expect(offline).toMatchObject({ status: 'logged-in', user: { avatarVersion: 1, avatarDataUrl: 'data:image/webp;base64,AQID' } })
      expect(await dev.engine.accountSetAvatar(new Uint8Array([9]), 'image/png')).toEqual({ ok: false, error: 'Serve la connessione a internet' })
      expect(await dev.engine.accountChangePassword('a', 'abcdef', 'abcdef')).toEqual({ ok: false, error: 'Serve la connessione a internet' })
      server.state.online = true
      expect(await dev.engine.accountChangePassword('wrong', 'abcdef', 'abcdef')).toEqual({ ok: false, error: 'Password attuale errata' })
      expect(await dev.engine.accountChangePassword('a', 'abcdef', 'abcdeg')).toEqual({ ok: false, error: 'Le password non coincidono' })
      expect(await dev.engine.accountChangePassword('test-password-123', 'abcdef', 'abcdef')).toEqual({ ok: true })
      expect(await dev.engine.accountRemoveAvatar()).toEqual({ ok: true })
      expect((await dev.engine.authGetState())).toMatchObject({ user: { avatarVersion: 0 } })
      expect(JSON.stringify(await dev.engine.authGetState())).not.toContain('avatarDataUrl')
    } finally {
      await dev.dispose()
    }
  })

  it('clears cached avatar without GET when server reports avatarVersion 0', async () => {
    const server = createFakeServer()
    const dev = createDevice(makeDir(), server.fetch)
    try {
      await dev.engine.authLogin(loginInput)
      await dev.engine.syncNow()
      expect(await dev.engine.accountSetAvatar(new Uint8Array([9]), 'image/png')).toEqual({ ok: true })
      expect(await dev.engine.authGetState()).toMatchObject({ user: { avatarVersion: 1, avatarDataUrl: 'data:image/webp;base64,AQID' } })
      server.state.user = { ...server.state.user, avatarVersion: 0 }
      let avatarGets = 0
      dev.engine.setFetcherForTest((input, init) => {
        if (String(input).includes('/account/avatar') && (init?.method ?? 'GET') === 'GET') avatarGets++
        return server.fetch(input, init)
      })
      await dev.engine.syncNow()
      expect(avatarGets).toBe(0)
      expect(await dev.engine.authGetState()).toMatchObject({ user: { avatarVersion: 0 } })
      expect(JSON.stringify(await dev.engine.authGetState())).not.toContain('avatarDataUrl')
    } finally {
      await dev.dispose()
    }
  })

  it('returns distinct server error message on 5xx vs real offline', async () => {
    const server = createFakeServer()
    const dev = createDevice(makeDir(), server.fetch)
    try {
      await dev.engine.authLogin(loginInput)
      server.state.online = false
      expect(await dev.engine.accountChangePassword('test-password-123', 'abcdef', 'abcdef')).toEqual({ ok: false, error: 'Serve la connessione a internet' })
      server.state.online = true
      server.state.statusOverride = 502
      expect(await dev.engine.accountChangePassword('test-password-123', 'abcdef', 'abcdef')).toEqual({ ok: false, error: 'Il server non risponde, riprova più tardi' })
      expect(await dev.engine.accountSetAvatar(new Uint8Array([9]), 'image/png')).toEqual({ ok: false, error: 'Il server non risponde, riprova più tardi' })
    } finally {
      await dev.dispose()
    }
  })

  it('keeps newer profile version when an older refreshProfile resolves late', async () => {
    const server = createFakeServer()
    server.state.user = { ...server.state.user, avatarVersion: 1 }
    const dev = createDevice(makeDir(), server.fetch)
    try {
      await dev.engine.authLogin(loginInput)
      await dev.engine.syncNow()
      const held = holdResponse(dev, server.fetch, '/auth/me')
      const oldSync = dev.engine.syncNow()
      await held.received
      await dev.engine.accountSetAvatar(new Uint8Array([9]), 'image/png')
      expect(await dev.engine.authGetState()).toMatchObject({ user: { avatarVersion: 2 } })
      held.release()
      await oldSync
      expect(await dev.engine.authGetState()).toMatchObject({ user: { avatarVersion: 2 } })
    } finally {
      await dev.dispose()
    }
  })

  it('refreshes profile avatar immediately after use-account choice', async () => {
    const first = createFakeServer()
    const second = createFakeServer({ records: [volumeRecord(31)] })
    second.state.user = { ...second.state.user, id: 'u-2', avatarVersion: 3 }
    const dev = createDevice(makeDir(), first.fetch)
    try {
      await dev.engine.authLogin(loginInput)
      await dev.engine.syncNow()
      first.state.tokens.clear()
      dev.stores.settings.update({ player: { volume: 51 } })
      await dev.engine.syncNow()
      dev.engine.setFetcherForTest(second.fetch)
      expect(await dev.engine.authLogin(loginInput)).toMatchObject({ ok: true, pendingChoice: 'switch' })
      await dev.engine.authFirstLoginChoice('use-account')
      await vi.waitFor(async () => {
        expect(await dev.engine.authGetState()).toMatchObject({ user: { avatarVersion: 3, avatarDataUrl: 'data:image/webp;base64,AQID' } })
      })
    } finally {
      await dev.dispose()
    }
  })

  it('refuses logout when outbox has pending ops unless forced, then wipes local state', async () => {
    const server = createFakeServer()
    const dev = createDevice(makeDir(), server.fetch)
    try {
      await dev.engine.authLogin({ username: 'mario', password: 'test-password-123' })
      await dev.engine.syncNow()
      await dev.stores.secrets.set('tmdb:apiKey', 'fake-tmdb-key-9999')
      await dev.engine.syncNow()

      server.state.online = false
      dev.stores.settings.update({ player: { volume: 12 } })

      const refused = await dev.engine.authLogout(false)
      expect(refused).toEqual({ ok: false, pending: 1 })
      expect((await dev.engine.authGetState()).status).toBe('logged-in')

      server.state.online = true
      const forced = await dev.engine.authLogout(true)
      expect(forced).toEqual({ ok: true })
      expect(server.state.logoutCount).toBe(1)
      expect(await dev.engine.authGetState()).toEqual({ status: 'logged-out' })
      expect(dev.stores.settings.get().player.volume).toBe(100)
      expect(dev.stores.secrets.get('tmdb:apiKey')).toBeNull()
      expect(dev.engine.syncGetStatus().pending).toBe(0)
    } finally {
      await dev.dispose()
    }
  })

  it('does not re-enqueue pulled records back into the outbox', async () => {
    const server = createFakeServer({
      records: [
        {
          collection: 'settings',
          key: 'player.volume',
          value: 42,
          deleted: false,
          version: 1,
          clientUpdatedAt: 5000,
          updatedAt: 5000
        }
      ]
    })
    const dev = createDevice(makeDir(), server.fetch)
    try {
      await dev.engine.authLogin({ username: 'mario', password: 'test-password-123' })
      await dev.engine.syncNow()
      expect(dev.stores.settings.get().player.volume).toBe(42)
      expect(dev.engine.syncGetStatus().pending).toBe(0)
      expect(server.state.receivedPushBatches).toHaveLength(0)
    } finally {
      await dev.dispose()
    }
  })

  it('never leaks secrets into records, logs, or plaintext outbox.json and syncs addon manifestUrls as secrets', async () => {
    const server = createFakeServer()
    const dir = makeDir()
    const dev = createDevice(dir, server.fetch)
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      await dev.engine.authLogin({ username: 'mario', password: 'test-password-123' })
      await dev.engine.syncNow()

      server.state.online = false
      const fakeKey = 'FAKE_DEBRID_SECRET_ABC12345'
      const fakeManifest = 'https://torrentio.test/key=FAKE_MANIFEST_SECRET_9999/manifest.json'
      await dev.stores.secrets.set('debrid:alldebrid', fakeKey)
      dev.stores.addonsStore.set([sampleAddon('custom.addon', fakeManifest)])
      await dev.engine.flush()

      const rawOutbox = readFileSync(join(dir, 'outbox.json'), 'utf8')
      expect(rawOutbox).not.toContain(fakeKey)
      expect(rawOutbox).not.toContain('FAKE_MANIFEST_SECRET_9999')

      server.state.online = true
      await dev.engine.syncNow()

      const allPushedJson = JSON.stringify(server.state.receivedPushBatches)
      expect(allPushedJson).not.toContain(fakeKey)
      expect(allPushedJson).not.toContain('FAKE_MANIFEST_SECRET_9999')
      expect(server.state.secrets.get('debrid:alldebrid')?.value).toBe(fakeKey)
      expect(server.state.secrets.get('addon:custom.addon:manifestUrl')?.value).toBe(fakeManifest)

      const masked = await dev.engine.secretsListMasked()
      expect(JSON.stringify(masked)).not.toContain(fakeKey)
      expect(masked.find((m) => m.name === 'debrid:alldebrid')?.masked).toBe('••••2345')

      const allLogs = [...logSpy.mock.calls, ...warnSpy.mock.calls, ...errSpy.mock.calls].flat().join(' ')
      expect(allLogs).not.toContain(fakeKey)
      expect(allLogs).not.toContain('FAKE_MANIFEST_SECRET_9999')
    } finally {
      logSpy.mockRestore()
      warnSpy.mockRestore()
      errSpy.mockRestore()
      await dev.dispose()
    }
  })

  it('handles first login with local data: upload-local vs use-account', async () => {
    const server = createFakeServer({
      records: [
        {
          collection: 'settings',
          key: 'ui.textSize',
          value: 'large',
          deleted: false,
          version: 1,
          clientUpdatedAt: 100,
          updatedAt: 100
        }
      ],
      secrets: { 'tmdb:apiKey': 'server-tmdb-key-1111' }
    })

    // PC 1: has local data, chooses upload-local
    const dir1 = makeDir()
    const pc1 = createDevice(dir1, server.fetch)
    pc1.stores.libraryStore.update((lib) => ({
      ...lib,
      watched: { ttLocal: { metaId: 'ttLocal', videoId: 'ttLocal', watchedAt: 7777 } }
    }))
    await pc1.stores.secrets.set('debrid:alldebrid', 'local-debrid-key-2222')
    const r1 = await pc1.engine.authLogin({ username: 'mario', password: 'test-password-123' })
    expect(r1).toMatchObject({ ok: true, hasLocalData: true, accountIsEmpty: false })
    await pc1.engine.authFirstLoginChoice('upload-local')
    expect(server.state.records.get('watched\0ttLocal')?.clientUpdatedAt).toBe(7777)
    expect(server.state.secrets.get('debrid:alldebrid')?.value).toBe('local-debrid-key-2222')
    expect(pc1.stores.secrets.get('tmdb:apiKey')).toBe('server-tmdb-key-1111')
    expect(pc1.stores.settings.get().ui.textSize).toBe('large')
    await pc1.dispose()

    // PC 2: has local data, chooses use-account
    const dir2 = makeDir()
    const pc2 = createDevice(dir2, server.fetch)
    pc2.stores.libraryStore.update((lib) => ({
      ...lib,
      watched: { ttDiscard: { metaId: 'ttDiscard', videoId: 'ttDiscard', watchedAt: 9999 } }
    }))
    const r2 = await pc2.engine.authLogin({ username: 'mario', password: 'test-password-123' })
    expect(r2).toMatchObject({ ok: true, hasLocalData: true })
    await pc2.engine.authFirstLoginChoice('use-account')
    expect(pc2.stores.libraryStore.get().watched['ttDiscard']).toBeUndefined()
    expect(pc2.stores.libraryStore.get().watched['ttLocal']).toBeDefined()
    await pc2.dispose()
  })

  it('supports offline login and preserves local data on 401 session revocation', async () => {
    const server = createFakeServer()
    const dir = makeDir()
    const dev = createDevice(dir, server.fetch)
    try {
      await dev.engine.authLogin({ username: 'mario', password: 'test-password-123' })
      dev.stores.settings.update({ player: { volume: 55 } })
      await dev.engine.syncNow()

      // Restart while server is unreachable -> offline login works
      await dev.dispose()
      server.state.online = false
      const offlineDev = createDevice(dir, server.fetch)
      const state = await offlineDev.engine.authGetState()
      expect(state).toEqual({ status: 'logged-in', user: server.state.user, offline: true })
      expect(offlineDev.stores.settings.get().player.volume).toBe(55)

      // Server comes back, but admin revoked all tokens -> 401 emits logged-out and keeps local data
      server.state.online = true
      server.state.tokens.clear()
      await offlineDev.engine.syncNow()
      expect(offlineDev.events).toContainEqual({ event: 'auth:changed', payload: { status: 'logged-out' } })
      expect(offlineDev.stores.settings.get().player.volume).toBe(55)
      await offlineDev.dispose()
    } finally {
      await dev.dispose()
    }
  })

  const loginInput = { username: 'mario', password: 'test-password-123' }
  const volumeRecord = (value: number, version = 1, clientUpdatedAt = 100): SyncRecord => ({
    collection: 'settings', key: 'player.volume', value, deleted: false, version, clientUpdatedAt, updatedAt: 100
  })

  function holdResponse(dev: DeviceHarness, fetcher: typeof fetch, path: string) {
    let received!: () => void
    let release!: () => void
    const receivedPromise = new Promise<void>((resolve) => { received = resolve })
    const releasePromise = new Promise<void>((resolve) => { release = resolve })
    let held = false
    dev.engine.setFetcherForTest(async (input, init) => {
      const response = await fetcher(input, init)
      if (!held && String(input).includes(path)) {
        held = true
        received()
        await releasePromise
      }
      return response
    })
    return { received: receivedPromise, release }
  }

  it('sync#1 queues an unrelated edit while a remote store flush is pending', async () => {
    const server = createFakeServer()
    const dev = createDevice(makeDir(), server.fetch)
    try {
      await dev.engine.authLogin(loginInput)
      await dev.engine.syncNow()
      const applying = dev.stores.applyRemoteRecords([volumeRecord(31)])
      dev.stores.settings.update({ player: { hdr: false } })
      await applying
      expect(dev.engine.syncGetStatus().pending).toBe(1)
    } finally { await dev.dispose() }
  })

  it('sync#2 does not apply the superseding value of an earlier push after a later edit wins', async () => {
    const server = createFakeServer({ records: [volumeRecord(31)] })
    let clock = 50
    const dev = createDevice(makeDir(), server.fetch, { now: () => ++clock })
    try {
      await dev.engine.authLogin(loginInput)
      await dev.engine.syncNow()
      dev.stores.settings.update({ player: { volume: 41 } })
      const fetchWithoutPull: typeof fetch = (input, init) => String(input).includes('/sync/pull')
        ? Promise.resolve(new Response(null, { status: 503 })) : server.fetch(input, init)
      const held = holdResponse(dev, fetchWithoutPull, '/sync/push')
      const syncing = dev.engine.syncNow()
      await held.received
      clock = 150
      dev.stores.settings.update({ player: { volume: 51 } })
      held.release()
      await syncing
      expect(server.state.records.get('settings\0player.volume')?.value).toBe(51)
      expect(dev.stores.settings.get().player.volume).toBe(51)
    } finally { await dev.dispose() }
  })

  it('sync#3 skips a pulled value if an edit to the key arrived during the request', async () => {
    const server = createFakeServer({ records: [volumeRecord(31)] })
    const dev = createDevice(makeDir(), server.fetch)
    const held = holdResponse(dev, server.fetch, '/sync/pull')
    try {
      await dev.engine.authLogin(loginInput)
      await held.received
      dev.stores.settings.update({ player: { volume: 51 } })
      held.release()
      await dev.engine.syncNow()
      expect(dev.stores.settings.get().player.volume).toBe(51)
      expect(dev.engine.syncGetStatus().pending).toBe(1)
    } finally { held.release(); await dev.dispose() }
  })

  it('sync#4 survives a crash after the local store flush with the async outbox flush killed', async () => {
    vi.useFakeTimers()
    const server = createFakeServer()
    const dev = createDevice(makeDir(), server.fetch)
    try {
      await dev.engine.authLogin(loginInput)
      await dev.engine.syncNow()
      dev.stores.settings.update({ player: { volume: 51 } })
      await dev.stores.settings.flush()
      dev.engine.stop()
      vi.clearAllTimers()
      const reopened = createDevice(dev.dir, server.fetch)
      try {
        expect(reopened.stores.settings.get().player.volume).toBe(51)
        await reopened.engine.syncNow()
        expect(server.state.records.get('settings\0player.volume')?.value).toBe(51)
      } finally { await reopened.dispose() }
    } finally { dev.engine.stop() }
  })

  it('sync#4 replays the journal if the process stops before either addon or secret reaches disk', async () => {
    vi.useFakeTimers()
    const server = createFakeServer()
    const dev = createDevice(makeDir(), server.fetch)
    const url = 'https://test.invalid/fake-local-url'
    try {
      await dev.engine.authLogin(loginInput)
      await dev.engine.syncNow()
      dev.stores.addonsStore.set([sampleAddon('custom', url)])
      dev.engine.stop()
      vi.clearAllTimers()
      const reopened = createDevice(dev.dir, server.fetch)
      try {
        expect(reopened.stores.addonsStore.get()?.[0].manifestUrl).toBe(url)
        await reopened.engine.syncNow()
        expect(server.state.secrets.get('addon:custom:manifestUrl')?.value).toBe(url)
      } finally { await reopened.dispose() }
    } finally { dev.engine.stop() }
  })

  it('sync#5 keeps local secrets and reopens the pending first-login choice after restart', async () => {
    const server = createFakeServer({ secrets: { 'tmdb:apiKey': 'fake-account' } })
    const dev = createDevice(makeDir(), server.fetch)
    await dev.stores.secrets.set('tmdb:apiKey', 'fake-local')
    await dev.engine.authLogin(loginInput)
    await dev.dispose()
    const reopened = createDevice(dev.dir, server.fetch)
    try {
      await reopened.engine.syncNow()
      expect(reopened.stores.secrets.get('tmdb:apiKey')).toBe('fake-local')
      expect(await reopened.engine.authGetState()).toMatchObject({ status: 'logged-in', pendingChoice: 'first' })
      await reopened.engine.authFirstLoginChoice('upload-local')
      expect(server.state.secrets.get('tmdb:apiKey')?.value).toBe('fake-local')
    } finally { await reopened.dispose() }
  })

  it('sync#6 preserves local data and the choice when a later staging page fails', async () => {
    const server = createFakeServer({ records: [volumeRecord(31)], secrets: { 'tmdb:apiKey': 'fake-account' } })
    const dev = createDevice(makeDir(), server.fetch)
    try {
      dev.stores.settings.update({ player: { volume: 51 } })
      await dev.stores.secrets.set('tmdb:apiKey', 'fake-local')
      await dev.engine.authLogin(loginInput)
      dev.engine.setFetcherForTest((input, init) => {
        const url = String(input)
        if (url.includes('/sync/pull?since=0')) return Promise.resolve(Response.json({ records: [volumeRecord(31)], cursor: 1, more: true }))
        if (url.includes('/sync/pull')) return Promise.resolve(new Response(null, { status: 503 }))
        return server.fetch(input, init)
      })
      await expect(dev.engine.authFirstLoginChoice('use-account')).rejects.toThrow()
      expect(dev.stores.settings.get().player.volume).toBe(51)
      expect(dev.stores.secrets.get('tmdb:apiKey')).toBe('fake-local')
      expect(await dev.engine.authGetState()).toMatchObject({ pendingChoice: 'first' })
      dev.engine.setFetcherForTest(server.fetch)
      await dev.engine.authFirstLoginChoice('use-account')
      expect(dev.stores.settings.get().player.volume).toBe(31)
    } finally { await dev.dispose() }
  })

  it('sync#7 journals edits made after a 401 and delivers them after same-account login', async () => {
    const server = createFakeServer()
    const dev = createDevice(makeDir(), server.fetch)
    try {
      await dev.engine.authLogin(loginInput)
      await dev.engine.syncNow()
      server.state.tokens.clear()
      await dev.engine.syncNow()
      dev.stores.settings.update({ player: { volume: 51 } })
      expect(dev.engine.syncGetStatus().pending).toBe(1)
      await dev.engine.authLogin(loginInput)
      await dev.engine.syncNow()
      expect(server.state.records.get('settings\0player.volume')?.value).toBe(51)
    } finally { await dev.dispose() }
  })

  it('sync#9 retains an unreadable queued secret and resends it after login without clobbering it', async () => {
    const server = createFakeServer({ secrets: { 'tmdb:apiKey': 'fake-account' } })
    const dev = createDevice(makeDir(), server.fetch)
    const decrypt = fakeCrypto.decrypt
    const spy = vi.spyOn(fakeCrypto, 'decrypt')
    try {
      await dev.engine.authLogin(loginInput)
      await dev.engine.syncNow()
      server.state.online = false
      await dev.stores.secrets.set('tmdb:apiKey', 'fake-new')
      spy.mockImplementation((cipher) => {
        if (decrypt(cipher) === 'fake-new') throw new Error('temporarily locked')
        return decrypt(cipher)
      })
      server.state.online = true
      expect((await dev.engine.syncNow()).pending).toBe(1)
      spy.mockRestore()
      server.state.tokens.clear()
      await dev.engine.syncNow()
      await dev.engine.authLogin(loginInput)
      expect(dev.stores.secrets.get('tmdb:apiKey')).toBe('fake-new')
      await dev.engine.syncNow()
      expect(server.state.secrets.get('tmdb:apiKey')?.value).toBe('fake-new')
    } finally { spy.mockRestore(); await dev.dispose() }
  })

  it('sync#9 guards a fresh local secret against a stale fetch and polls for secret-only deletions', async () => {
    const server = createFakeServer({ secrets: { 'tmdb:apiKey': 'fake-account' } })
    const dev = createDevice(makeDir(), server.fetch)
    try {
      await dev.engine.authLogin(loginInput)
      await dev.engine.syncNow()
      const held = holdResponse(dev, server.fetch, '/secrets/plain')
      const syncing = dev.engine.syncNow()
      await held.received
      try { await dev.stores.secrets.set('tmdb:apiKey', 'fake-new') } finally { held.release() }
      await syncing
      expect(dev.stores.secrets.get('tmdb:apiKey')).toBe('fake-new')
      await dev.engine.syncNow()
      expect(server.state.secrets.get('tmdb:apiKey')?.value).toBe('fake-new')
      server.state.secrets.delete('tmdb:apiKey')
      await dev.engine.syncNow()
      expect(dev.stores.secrets.get('tmdb:apiKey')).toBeNull()
    } finally { await dev.dispose() }
  })

  it('sync#10 drops account A’s pull when it arrives after logout and account B’s login', async () => {
    const first = createFakeServer({ records: [volumeRecord(31, 40)] })
    const second = createFakeServer({ records: [volumeRecord(51, 2)] })
    second.state.user = { ...second.state.user, id: 'u-2' }
    const dev = createDevice(makeDir(), first.fetch)
    const held = holdResponse(dev, first.fetch, '/sync/pull')
    try {
      await dev.engine.authLogin(loginInput)
      await held.received
      const old = dev.engine.syncNow()
      await dev.engine.authLogout()
      dev.engine.setFetcherForTest(second.fetch)
      await dev.engine.authLogin(loginInput)
      held.release()
      await old
      await dev.engine.syncNow()
      expect(dev.stores.settings.get().player.volume).toBe(51)
    } finally { held.release(); await dev.dispose() }
  })

  it('sync#15 keeps an addon secret on its own side of removal and reinstall', async () => {
    const server = createFakeServer()
    let clock = 100
    const dev = createDevice(makeDir(), server.fetch, { now: () => ++clock })
    try {
      await dev.engine.authLogin(loginInput)
      await dev.engine.syncNow()
      dev.stores.addonsStore.set([sampleAddon('custom', 'https://test.invalid/old')])
      dev.stores.addonsStore.set([])
      dev.stores.addonsStore.set([sampleAddon('custom', 'https://test.invalid/new')])
      const operations: string[] = []
      dev.engine.setFetcherForTest((input, init) => {
        if (String(input).includes('/sync/push')) operations.push(...(JSON.parse(String(init?.body)).ops as PushOp[]).map((op) => op.value === null ? 'remove' : 'install'))
        if (String(input).includes('/secrets/addon')) operations.push(init?.method === 'DELETE' ? 'delete' : JSON.parse(String(init?.body)).value)
        return server.fetch(input, init)
      })
      await dev.engine.syncNow()
      expect(operations).toEqual(['install', 'https://test.invalid/old', 'remove', 'delete', 'install', 'https://test.invalid/new'])
    } finally { await dev.dispose() }
  })

  it('sync#16 asks before replacing pending edits when login changes account after a 401', async () => {
    const first = createFakeServer()
    const second = createFakeServer({ records: [volumeRecord(31)] })
    second.state.user = { ...second.state.user, id: 'u-2' }
    const dev = createDevice(makeDir(), first.fetch)
    try {
      await dev.engine.authLogin(loginInput)
      await dev.engine.syncNow()
      first.state.tokens.clear()
      dev.stores.settings.update({ player: { volume: 51 } })
      await dev.engine.syncNow()
      dev.engine.setFetcherForTest(second.fetch)
      expect(await dev.engine.authLogin(loginInput)).toMatchObject({ ok: true, hasLocalData: true, pendingChoice: 'switch' })
      expect(dev.stores.settings.get().player.volume).toBe(51)
      expect(dev.engine.syncGetStatus().pending).toBe(1)
      await expect(dev.engine.authFirstLoginChoice('upload-local')).rejects.toThrow()
      await dev.engine.authFirstLoginChoice('use-account')
      expect(dev.stores.settings.get().player.volume).toBe(31)
      expect(dev.engine.syncGetStatus().pending).toBe(0)
      expect(second.state.receivedPushBatches).toEqual([])
    } finally { await dev.dispose() }
  })

  it('coalesces progress ops while offline and batches >100 ops into chunks of 100', async () => {
    const server = createFakeServer()
    const dev = createDevice(makeDir(), server.fetch)
    try {
      await dev.engine.authLogin({ username: 'mario', password: 'test-password-123' })
      await dev.engine.syncNow()

      server.state.online = false
      for (let pos = 10; pos <= 50; pos += 10) {
        dev.stores.libraryStore.update((lib) => ({
          ...lib,
          progress: {
            ...lib.progress,
            'tt1:1:1': { videoId: 'tt1:1:1', metaId: 'tt1', type: 'series', positionSec: pos, durationSec: 100, updatedAt: pos * 1000 }
          }
        }))
      }
      // All 5 progress updates for the same videoId coalesce to 1 op
      expect(dev.engine.syncGetStatus().pending).toBe(1)

      // Queue 120 distinct watched entries
      dev.stores.libraryStore.update((lib) => {
        const watched = { ...lib.watched }
        for (let i = 0; i < 120; i++) {
          watched[`tt${i}`] = { metaId: `tt${i}`, videoId: `tt${i}`, watchedAt: 1000 + i }
        }
        return { ...lib, watched }
      })
      expect(dev.engine.syncGetStatus().pending).toBe(121)

      server.state.online = true
      await dev.engine.syncNow()
      expect(dev.engine.syncGetStatus().pending).toBe(0)
      expect(server.state.receivedPushBatches.map((b) => b.length)).toEqual([100, 21])
      expect(server.state.records.get('progress\0tt1:1:1')?.value).toMatchObject({ positionSec: 50 })
    } finally {
      await dev.dispose()
    }
  })
})
