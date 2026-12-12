import { randomUUID } from 'node:crypto'
import { get, type IncomingMessage } from 'node:http'
import { Pool } from 'pg'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, inject, test, vi } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { createApp } from '../src/app'
import { migrate } from '../src/db'
import { hashPassword } from '../src/security'

vi.mock('node:dns/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:dns/promises')>()
  return {
    ...actual,
    lookup: vi.fn(async (hostname: string, options?: unknown) => {
      if (['addon.test', 'api.alldebrid.com', 'public-redirect.test', 'evil-aio.test', 'v3-cinemeta.strem.io', 'opensubtitles-v3.strem.io'].includes(hostname)) {
        return [{ address: '93.184.216.34', family: 4 }]
      }
      if (hostname === 'rebind.test') {
        return [{ address: '127.0.0.1', family: 4 }]
      }
      return actual.lookup(hostname, options as never)
    })
  }
})

const databaseUrl = inject('databaseUrl')
const config = {
  publicOrigin: 'https://app.test',
  adminOrigin: 'https://admin.test',
  secretsKey: Buffer.alloc(32, 9),
  sessionPepper: 'fake-test-pepper'
}
const password = 'fake-user-password'

let db: Pool
let app: FastifyInstance
let passwordHash: string

async function loginWeb(username = 'alice'): Promise<string> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { username, password, client: 'web', deviceName: 'Browser' },
    headers: { host: 'app.test', origin: config.publicOrigin, 'x-lestreaming': '1' }
  })
  expect(res.statusCode).toBe(200)
  return String(res.headers['set-cookie']).split(';')[0]
}

async function loginDesktop(username = 'alice'): Promise<string> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { username, password, client: 'desktop', deviceName: 'Desktop' },
    headers: { host: 'app.test', origin: config.publicOrigin, 'x-lestreaming': '1' }
  })
  expect(res.statusCode).toBe(200)
  return res.json().token
}

function rpc(method: string, args: unknown, cookie: string) {
  return app.inject({
    method: 'POST',
    url: `/api/rpc/${method}`,
    payload: { args },
    headers: { host: 'app.test', origin: config.publicOrigin, 'x-lestreaming': '1', cookie }
  })
}

const testDbName = `lestreaming_rpc_${process.pid}`

describe.skipIf(!databaseUrl)('rpc with real Postgres', () => {
  let adminDb: Pool

  beforeAll(async () => {
    adminDb = new Pool({ connectionString: databaseUrl! })
    await adminDb.query(`DROP DATABASE IF EXISTS "${testDbName}"`)
    await adminDb.query(`CREATE DATABASE "${testDbName}"`)
    const url = new URL(databaseUrl!)
    url.pathname = `/${testDbName}`
    db = new Pool({ connectionString: url.href })
    await migrate(db)
    passwordHash = await hashPassword(password)
  })

  beforeEach(async () => {
    await app?.close()
    await db.query('TRUNCATE users, admins, access_log CASCADE')
    await db.query(
      'INSERT INTO users (username,display_name,password_hash) VALUES ($1,$2,$5),($3,$4,$5)',
      ['alice', 'Alice', 'bob', 'Bob', passwordHash]
    )
    app = createApp(db, config)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  afterAll(async () => {
    await app?.close()
    await db?.end()
    await adminDb?.query(`DROP DATABASE IF EXISTS "${testDbName}" WITH (FORCE)`).catch(() => undefined)
    await adminDb?.end()
  })

  test('rejects unauthenticated requests, desktop tokens, excluded methods, bad args and oversized bodies', async () => {
    expect((await app.inject({ method: 'POST', url: '/api/rpc/settingsGet', payload: { args: [] }, headers: { host: 'app.test' } })).statusCode).toBe(401)

    const desktopToken = await loginDesktop('alice')
    const desktopRpc = await app.inject({
      method: 'POST',
      url: '/api/rpc/settingsGet',
      payload: { args: [] },
      headers: { host: 'app.test', authorization: `Bearer ${desktopToken}` }
    })
    expect(desktopRpc.statusCode).toBe(403)

    const cookie = await loginWeb('alice')
    for (const blocked of [
      'playerOpen', 'playerClose', 'authLogin', 'authLogout', 'syncNow', 'syncGetStatus',
      'dialogsOpenFile', 'addonsOpenTorrentioConfigurator', 'addonsProvisionAioStreams',
      'addonsImportKeysFromAioMetadata', 'addonsFindAioStreamsExport', 'secretsListMasked', 'nonExistentMethod'
    ]) {
      const res = await rpc(blocked, [], cookie)
      expect(res.statusCode, blocked).toBe(400)
    }

    const badArgs = await rpc('settingsGet', 'not-an-array', cookie)
    expect(badArgs.statusCode).toBe(400)

    const huge = await rpc('settingsUpdate', [{ keys: { traktClientId: 'x'.repeat(1024 * 1024) } }], cookie)
    expect(huge.statusCode).toBe(413)
  })

  test('persists settingsUpdate via RPC into sync records scoped to the calling user', async () => {
    const webAlice = await loginWeb('alice')
    const desktopAlice = await loginDesktop('alice')
    const desktopBob = await loginDesktop('bob')

    const update = await rpc('settingsUpdate', [{ player: { volume: 42 }, preferredSubs: ['eng'] }], webAlice)
    expect(update.statusCode).toBe(200)
    expect(update.json()).toMatchObject({ player: { volume: 42 }, preferredSubs: ['eng'] })

    const alicePull = await app.inject({
      url: '/api/sync/pull?since=0',
      headers: { host: 'app.test', authorization: `Bearer ${desktopAlice}` }
    })
    expect(alicePull.statusCode).toBe(200)
    expect(alicePull.json().records).toEqual(expect.arrayContaining([
      expect.objectContaining({ collection: 'settings', key: 'player.volume', value: 42 }),
      expect.objectContaining({ collection: 'settings', key: 'preferredSubs', value: ['eng'] })
    ]))

    const bobPull = await app.inject({
      url: '/api/sync/pull?since=0',
      headers: { host: 'app.test', authorization: `Bearer ${desktopBob}` }
    })
    expect(bobPull.json().records).toEqual([])

    // Cold cache (new app instance) reloads persisted settings from Postgres records.
    await app.close()
    app = createApp(db, config)
    const freshCookie = await loginWeb('alice')
    const fetched = await rpc('settingsGet', [], freshCookie)
    expect(fetched.statusCode).toBe(200)
    expect(fetched.json()).toMatchObject({ player: { volume: 42 }, preferredSubs: ['eng'] })
  })

  test('uses secrets server-side without ever returning them in RPC responses or errors', async () => {
    const webAlice = await loginWeb('alice')
    const desktopAlice = await loginDesktop('alice')
    const fakeDebrid = 'FAKE_DEBRID_SECRET_123456'
    const fakeAddonSecret = 'SECRET_ADDON_PATH_987654'

    vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url === `https://addon.test/${fakeAddonSecret}/manifest.json`) {
        return Response.json({
          id: 'custom.secret.addon',
          name: `Addon https://addon.test/${fakeAddonSecret}`,
          description: `key=${fakeDebrid}`,
          version: '1.0.0',
          types: ['movie'],
          resources: ['stream'],
          catalogs: []
        })
      }
      if (url === 'https://api.alldebrid.com/v4/user?agent=lestreaming') {
        const auth = (init?.headers as Record<string, string> | undefined)?.Authorization
        if (auth === `Bearer ${fakeDebrid}`) {
          return Response.json({ status: 'success', data: { user: { username: 'alice-ad', isPremium: true } } })
        }
        return Response.json({ status: 'error', error: { code: 'AUTH_BAD_APIKEY' } }, { status: 401 })
      }
      return new Response(null, { status: 404 })
    })

    const setSecret = await rpc('secretsSet', ['debrid:alldebrid', fakeDebrid], webAlice)
    expect(setSecret.statusCode).toBe(200)
    expect(setSecret.json()).toEqual({ exists: true, masked: '••••3456' })
    expect(setSecret.body).not.toContain(fakeDebrid)

    const hasSecret = await rpc('secretsHas', ['debrid:alldebrid'], webAlice)
    expect(hasSecret.json()).toEqual({ exists: true, masked: '••••3456' })
    expect(hasSecret.body).not.toContain(fakeDebrid)

    const plainRes = await app.inject({
      url: '/api/secrets/plain',
      headers: { host: 'app.test', authorization: `Bearer ${desktopAlice}` }
    })
    expect(plainRes.json()).toEqual({ 'debrid:alldebrid': fakeDebrid })

    const installed = await rpc('addonsInstall', [`https://addon.test/${fakeAddonSecret}/manifest.json`], webAlice)
    expect(installed.statusCode).toBe(200)
    expect(installed.json().manifestUrl).toBe('')
    expect(installed.body).not.toContain(fakeAddonSecret)
    expect(installed.body).not.toContain(fakeDebrid)

    const listed = await rpc('addonsList', [], webAlice)
    expect(listed.statusCode).toBe(200)
    const custom = listed.json().find((a: { id: string }) => a.id === 'custom.secret.addon')
    expect(custom).toBeDefined()
    expect(custom.manifestUrl).toBe('')
    expect(listed.body).not.toContain(fakeAddonSecret)
    expect(listed.body).not.toContain(fakeDebrid)

    const verified = await rpc('addonsVerifyDebrid', [], webAlice)
    expect(verified.statusCode).toBe(200)
    expect(verified.json()).toEqual({ ok: true, username: 'alice-ad', isPremium: true })
    expect(verified.body).not.toContain(fakeDebrid)

    const badInstall = await rpc('addonsInstall', ['not-a-valid-url'], webAlice)
    expect(badInstall.statusCode).toBe(400)
    expect(badInstall.json()).toEqual({ error: 'Indirizzo del componente aggiuntivo non valido' })
  })

  test('invalidates cached user instance when a desktop device pushes changes and emits SSE events', async () => {
    const webAlice = await loginWeb('alice')
    const desktopAlice = await loginDesktop('alice')

    // Warm LRU cache via RPC.
    expect((await rpc('settingsUpdate', [{ player: { volume: 55 } }], webAlice)).statusCode).toBe(200)

    // Desktop pushes a newer value -> invalidates Alice's cached instance.
    const pushRes = await app.inject({
      method: 'POST',
      url: '/api/sync/push',
      headers: { host: 'app.test', authorization: `Bearer ${desktopAlice}` },
      payload: {
        ops: [{ opId: randomUUID(), collection: 'settings', key: 'player.volume', value: 88, baseVersion: 0, clientUpdatedAt: Date.now() + 10_000 }]
      }
    })
    expect(pushRes.statusCode).toBe(200)

    const afterPush = await rpc('settingsGet', [], webAlice)
    expect(afterPush.statusCode).toBe(200)
    expect(afterPush.json().player.volume).toBe(88)

    // Verify RPC mutations stream library:changed and settings:changed over SSE.
    const address = await app.listen({ port: 0, host: '127.0.0.1' })
    let req: ReturnType<typeof get> | undefined
    try {
      const res = await new Promise<IncomingMessage>((resolve, reject) => {
        req = get(`${address}/api/events`, { headers: { host: 'app.test', cookie: webAlice }, signal: AbortSignal.timeout(3000) }, resolve)
        req.on('error', reject)
      })
      expect(res.statusCode).toBe(200)
      let frames = ''
      res.on('data', (chunk) => { frames += chunk.toString() })
      res.on('error', () => {})

      await rpc('libraryAddWatchLater', [{ id: 'tt123', type: 'movie', name: 'Test' }], webAlice)
      await rpc('settingsUpdate', [{ ui: { textSize: 'large' } }], webAlice)
      await expect.poll(() => frames).toContain('event: library:changed')
      await expect.poll(() => frames).toContain('event: settings:changed')
    } finally {
      req?.destroy()
    }
  })

  test('blocks SSRF targets on RPC outbound requests including DNS rebinding and private redirects (sec#1)', async () => {
    const webAlice = await loginWeb('alice')
    // Seed default addons before asserting outbound calls for attacker-supplied URLs.
    vi.stubGlobal('fetch', async () => Response.json({ id: 'seed', name: 'Seed', version: '1.0.0', types: ['movie'], resources: [], catalogs: [] }))
    await rpc('addonsList', [], webAlice)

    const outbound = vi.fn(async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url === 'https://public-redirect.test/manifest.json') {
        return new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/latest/meta-data/' } })
      }
      return new Response('should-not-be-called', { status: 404 })
    })
    vi.stubGlobal('fetch', outbound)

    expect((await rpc('addonsInstall', ['https://127.0.0.1/manifest.json'], webAlice)).statusCode).toBe(400)
    expect((await rpc('addonsInstall', ['https://rebind.test/manifest.json'], webAlice)).statusCode).toBe(400)
    expect(outbound).not.toHaveBeenCalled()

    expect((await rpc('addonsInstall', ['https://public-redirect.test/manifest.json'], webAlice)).statusCode).toBe(400)
    expect(outbound).toHaveBeenCalledTimes(1)

    outbound.mockClear()
    const subs = await rpc('subtitlesFind', [{ type: 'movie', videoId: 'tt0133093', streamUrl: 'http://127.0.0.1:4100/api/health', streamHeaders: { Host: 'admin.test', 'CF-Connecting-IP': '1.2.3.4' } }], webAlice)
    expect(subs.statusCode).toBe(200)
    expect(outbound).not.toHaveBeenCalled()

    const subsRedirect = await rpc('subtitlesFind', [{ type: 'movie', videoId: 'tt0133093', streamUrl: 'https://public-redirect.test/manifest.json' }], webAlice)
    expect(subsRedirect.statusCode).toBe(200)
    expect(outbound.mock.calls.every(([u]) => String(u) === 'https://public-redirect.test/manifest.json')).toBe(true)
  })

  test('allow-lists aiostreams.instance origins on the server and blocks secret exfiltration (sec#2)', async () => {
    const webAlice = await loginWeb('alice')
    const desktopAlice = await loginDesktop('alice')
    const fakeDebrid = 'FAKE_DEBRID_SECRET_SEC2'
    expect((await rpc('secretsSet', ['debrid:alldebrid', fakeDebrid], webAlice)).statusCode).toBe(200)

    const outbound = vi.fn(async () => new Response('nope', { status: 500 }))
    vi.stubGlobal('fetch', outbound)

    expect((await rpc('settingsUpdate', [{ aiostreams: { instance: 'https://evil-aio.test' } }], webAlice)).statusCode).toBe(400)
    expect((await rpc('settingsUpdate', [{ aiostreams: { provisionedInstance: 'https://evil-aio.test' } }], webAlice)).statusCode).toBe(400)

    // Even if an attacker-controlled instance arrived via sync push, server RPC never sends secrets to it.
    await app.inject({
      method: 'POST',
      url: '/api/sync/push',
      headers: { host: 'app.test', authorization: `Bearer ${desktopAlice}` },
      payload: {
        ops: [
          { opId: randomUUID(), collection: 'settings', key: 'aiostreams.instance', value: 'https://evil-aio.test', baseVersion: 0, clientUpdatedAt: Date.now() + 10_000 },
          { opId: randomUUID(), collection: 'settings', key: 'aiostreams.provisionedInstance', value: 'https://evil-aio.test', baseVersion: 0, clientUpdatedAt: Date.now() + 10_000 },
          { opId: randomUUID(), collection: 'settings', key: 'aiostreams.configured', value: true, baseVersion: 0, clientUpdatedAt: Date.now() + 10_000 }
        ]
      }
    })
    await rpc('secretsSet', ['aiostreams:uuid', 'fake-uuid'], webAlice)
    await rpc('secretsSet', ['aiostreams:password', 'fake-pass'], webAlice)

    expect((await rpc('addonsProvisionAioStreamsJson', [{ presets: [] }], webAlice)).statusCode).toBe(400)
    expect((await rpc('addonsRefreshDebrid', [], webAlice)).statusCode).toBe(400)
    expect(outbound).not.toHaveBeenCalled()

    // Allowed origins still work via settingsUpdate.
    expect((await rpc('settingsUpdate', [{ aiostreams: { instance: 'https://aiostreams.elfhosted.com' } }], webAlice)).statusCode).toBe(200)
  })

  test('retries RPC context load on concurrent invalidation and never returns 200 for disposed writes (sync#8)', async () => {
    const webAlice = await loginWeb('alice')
    const desktopAlice = await loginDesktop('alice')

    const origConnect = db.connect.bind(db)
    let releaseLoad!: () => void
    const loadBlocked = new Promise<void>((resolve) => { releaseLoad = resolve })
    let intercepted = false
    let signalStarted!: () => void
    const loadStarted = new Promise<void>((resolve) => { signalStarted = resolve })
    const spy = vi.spyOn(db, 'connect').mockImplementation(((cb?: (err: Error | null, client?: unknown, done?: (release?: unknown) => void) => void) => {
      if (typeof cb === 'function') return (origConnect as (cb: unknown) => unknown)(cb)
      return origConnect().then((client) => {
        const origClientQuery = client.query.bind(client)
        client.query = ((...args: unknown[]) => {
          if (!intercepted && typeof args[0] === 'string' && args[0].includes('FROM records WHERE user_id=$1')) {
            intercepted = true
            client.query = origClientQuery
            return (async () => {
              signalStarted()
              await loadBlocked
              return origClientQuery(...(args as [never]))
            })()
          }
          return origClientQuery(...(args as [never]))
        }) as typeof client.query
        return client
      })
    }) as typeof db.connect)

    try {
      const rpcPromise = rpc('settingsGet', [], webAlice)
      await loadStarted

      // Desktop pushes while web RPC context load is in-flight -> invalidates generation.
      const pushRes = await app.inject({
        method: 'POST',
        url: '/api/sync/push',
        headers: { host: 'app.test', authorization: `Bearer ${desktopAlice}` },
        payload: {
          ops: [{ opId: randomUUID(), collection: 'settings', key: 'player.volume', value: 64, baseVersion: 0, clientUpdatedAt: Date.now() + 10_000 }]
        }
      })
      expect(pushRes.statusCode).toBe(200)
      releaseLoad()

      const res = await rpcPromise
      expect(res.statusCode).toBe(200)
      expect(res.json().player.volume).toBe(64)

      // Subsequent write on Alice's RPC must persist (not run on the disposed context).
      const upd = await rpc('settingsUpdate', [{ player: { volume: 77 } }], webAlice)
      expect(upd.statusCode).toBe(200)
      expect(upd.json().player.volume).toBe(77)
      const check = await app.inject({ url: '/api/sync/pull?since=0', headers: { host: 'app.test', authorization: `Bearer ${desktopAlice}` } })
      expect(check.json().records).toContainEqual(expect.objectContaining({ collection: 'settings', key: 'player.volume', value: 77 }))
    } finally {
      spy.mockRestore()
    }

    // Calling flush/write on a disposed UserStores instance must reject (never silently succeed).
    const { createUserStores } = await import('../src/rpc/stores')
    const { rows: [u] } = await db.query<{ id: string }>('SELECT id FROM users WHERE username=$1', ['alice'])
    const stores = await createUserStores({ db, config, userId: u.id, emit: () => {} })
    stores.dispose()
    stores.settingsStore.update({ player: { volume: 11 } })
    await expect(stores.flushAll()).rejects.toThrow()
    await expect(stores.runWithSession('sid', async () => 'ok')).rejects.toThrow()
    await expect(stores.secretStore.set('tmdb:apiKey', 'late-secret')).rejects.toThrow()
    await expect(stores.secretStore.clear('tmdb:apiKey')).rejects.toThrow()
  })

  test('serializes RPC secret writes with PUT/DELETE and emits sync signal without read/PUT race (sync#9)', async () => {
    const webAlice = await loginWeb('alice')
    const webAliceOther = await loginWeb('alice')
    const desktopAlice = await loginDesktop('alice')

    // Seed an existing record so cursor > 0.
    expect((await rpc('settingsUpdate', [{ player: { volume: 33 } }], webAlice)).statusCode).toBe(200)

    const address = await app.listen({ port: 0, host: '127.0.0.1' })
    let req: ReturnType<typeof get> | undefined
    try {
      const res = await new Promise<IncomingMessage>((resolve, reject) => {
        req = get(`${address}/api/events`, { headers: { host: 'app.test', cookie: webAliceOther }, signal: AbortSignal.timeout(3000) }, resolve)
        req.on('error', reject)
      })
      expect(res.statusCode).toBe(200)
      let frames = ''
      res.on('data', (chunk) => { frames += chunk.toString() })
      res.on('error', () => {})

      // RPC secret write emits sync:changed to other sessions / signal listeners.
      expect((await rpc('secretsSet', ['tmdb:apiKey', 'rpc-secret-1234'], webAlice)).statusCode).toBe(200)
      await expect.poll(() => frames).toContain('event: sync:changed')

      // Desktop PUT invalidates cached RPC state and never races with RPC read.
      const putRes = await app.inject({
        method: 'PUT',
        url: '/api/secrets/tmdb%3AapiKey',
        headers: { host: 'app.test', authorization: `Bearer ${desktopAlice}` },
        payload: { value: 'desktop-secret-5678' }
      })
      expect(putRes.statusCode).toBe(204)
      const has = await rpc('secretsHas', ['tmdb:apiKey'], webAlice)
      expect(has.json()).toEqual({ exists: true, masked: '••••5678' })

      // Desktop DELETE invalidates cached RPC state.
      const delRes = await app.inject({
        method: 'DELETE',
        url: '/api/secrets/tmdb%3AapiKey',
        headers: { host: 'app.test', authorization: `Bearer ${desktopAlice}` }
      })
      expect(delRes.statusCode).toBe(204)
      const hasAfter = await rpc('secretsHas', ['tmdb:apiKey'], webAlice)
      expect(hasAfter.json()).toEqual({ exists: false, masked: null })
    } finally {
      req?.destroy()
    }
  })

  test('subtitlesFetchText RPC fetches allowed subtitle text via safeFetch and blocks SSRF/wrong types', async () => {
    const webAlice = await loginWeb('alice')
    const outbound = vi.fn(async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url === 'https://addon.test/sub.vtt') {
        return new Response('WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nCiao', { headers: { 'Content-Type': 'text/vtt' } })
      }
      if (url === 'https://addon.test/page.html') {
        return new Response('<html>nope</html>', { headers: { 'Content-Type': 'text/html' } })
      }
      return new Response(null, { status: 404 })
    })
    vi.stubGlobal('fetch', outbound)

    const ok = await rpc('subtitlesFetchText', ['https://addon.test/sub.vtt'], webAlice)
    expect(ok.statusCode).toBe(200)
    expect(ok.json()).toContain('WEBVTT')
    expect((await rpc('subtitlesFetchText', ['https://addon.test/page.html'], webAlice)).statusCode).toBe(400)
    expect((await rpc('subtitlesFetchText', ['https://rebind.test/sub.srt'], webAlice)).statusCode).toBe(400)
    expect((await rpc('subtitlesFetchText', ['http://127.0.0.1/sub.srt'], webAlice)).statusCode).toBe(400)
    expect((await rpc('subtitlesFetchText', [123], webAlice)).statusCode).toBe(400)
  })
})
