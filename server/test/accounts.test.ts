import { randomUUID } from 'node:crypto'
import { get, type IncomingMessage } from 'node:http'
import { setTimeout as sleep } from 'node:timers/promises'
import { generateSecret, generateSync } from 'otplib'
import { Pool } from 'pg'
import { afterAll, beforeAll, beforeEach, describe, expect, inject, test, vi } from 'vitest'
import type { FastifyInstance, InjectOptions } from 'fastify'
import { createApp } from '../src/app'
import { housekeeping, migrate } from '../src/db'
import { encrypt, hashPassword, tokenHash } from '../src/security'
import type { PushOp, PushResponse, PullResponse } from '../../src/shared/sync'

const databaseUrl = inject('databaseUrl')
const config = {
  publicOrigin: 'https://app.test', adminOrigin: 'https://admin.test',
  secretsKey: Buffer.alloc(32, 7), sessionPepper: 'fake-test-pepper'
}
const password = 'fake-user-password'
const secret = generateSecret()
const adminId = randomUUID()
let db: Pool
let app: FastifyInstance
let passwordHash: string
let aliceId: string
let bobId: string

function send(method: InjectOptions['method'], url: string, payload?: object, token?: string) {
  return app.inject({ method, url, payload, headers: { host: 'app.test', ...(token && { authorization: `Bearer ${token}` }) } })
}
function admin(method: InjectOptions['method'], url: string, payload?: object, cookie?: string, ip = '192.0.2.1') {
  return app.inject({ method, url, payload, remoteAddress: ip, headers: { host: 'admin.test', origin: config.adminOrigin, 'x-lestreaming': '1', ...(cookie && { cookie }) } })
}
function login(username = 'alice', pw = password, client = 'desktop') {
  return app.inject({ method: 'POST', url: '/api/auth/login', payload: { username, password: pw, client, deviceName: 'Test' }, headers: { host: 'app.test', origin: config.publicOrigin, 'x-lestreaming': '1' } })
}
async function desktop(username?: string): Promise<string> {
  const reply = await login(username)
  expect(reply.statusCode).toBe(200)
  return reply.json().token
}
function op(value: unknown, clientUpdatedAt: number, key = 'item'): PushOp {
  return { opId: randomUUID(), collection: 'watched', key, value, baseVersion: 0, clientUpdatedAt }
}
async function push(token: string, ...ops: PushOp[]): Promise<PushResponse> {
  const reply = await send('POST', '/api/sync/push', { ops }, token)
  expect(reply.statusCode).toBe(200)
  return reply.json()
}
async function pull(token: string, since = 0, limit = 500): Promise<PullResponse> {
  const reply = await send('GET', `/api/sync/pull?since=${since}&limit=${limit}`, undefined, token)
  expect(reply.statusCode).toBe(200)
  return reply.json()
}

describe.skipIf(!databaseUrl)('accounts with real Postgres', () => {
  beforeAll(async () => {
    db = new Pool({ connectionString: databaseUrl! })
    await migrate(db)
    await migrate(db)
    passwordHash = await hashPassword(password)
  })
  beforeEach(async () => {
    await app?.close()
    await db.query('TRUNCATE users, admins, access_log CASCADE')
    const { rows } = await db.query('INSERT INTO users (username,display_name,password_hash) VALUES ($1,$2,$5),($3,$4,$5) RETURNING id', ['alice', 'Alice', 'bob', 'Bob', passwordHash])
    ;[aliceId, bobId] = rows.map(row => row.id)
    const { iv, tag, ciphertext } = encrypt(config.secretsKey, `${adminId}|totp`, secret)
    await db.query('INSERT INTO admins (id,username,password_hash,totp_secret_encrypted) VALUES ($1,$2,$3,$4)', [adminId, 'owner', passwordHash, Buffer.concat([iv, tag, ciphertext])])
    app = createApp(db, config)
  })
  afterAll(async () => { await app?.close(); await db?.end() })

  test('logs in case-insensitively with a hashed desktop token and slides a valid desktop session', async () => {
    const token = await desktop('ALICE')
    expect(Buffer.from(token, 'base64url')).toHaveLength(32)
    const result = await db.query('UPDATE sessions SET expires_at=now()+ interval \'1 day\' WHERE token_hash=$1 RETURNING user_id', [tokenHash(token, config.sessionPepper)])
    expect(result.rows[0].user_id).toBe(aliceId)
    expect((await send('GET', '/api/auth/me', undefined, token)).json()).toMatchObject({ user: { username: 'alice', displayName: 'Alice' } })
    expect((await db.query("SELECT expires_at > now()+ interval '179 days' AS slid FROM sessions")).rows[0].slid).toBe(true)
  })

  test('uses the same denial for bad credentials, missing users, disabled users and a locked account', async () => {
    await db.query('UPDATE users SET disabled=true WHERE id=$1', [bobId])
    const denied = await login('missing')
    expect(denied.statusCode).toBe(401)
    expect((await login('bob')).body).toBe(denied.body)
    for (let i = 0; i < 5; i++) expect((await login('alice', 'bad')).body).toBe(denied.body)
    expect((await login()).body).toBe(denied.body)
    expect((await db.query('SELECT count(*)::int AS count FROM access_log WHERE NOT success')).rows[0].count).toBe(8)
  })

  test('limits login by socket IP and trusts CF-Connecting-IP only on loopback or trusted proxy CIDRs (sec#3)', async () => {
    const request = (i: number, remoteAddress: string) => app.inject({ method: 'POST', url: '/api/auth/login', remoteAddress, headers: { host: 'app.test', 'cf-connecting-ip': `198.51.100.${i}` }, payload: { username: 'nobody', password: 'bad', client: 'desktop' } })
    for (let i = 1; i <= 10; i++) expect((await request(i, '192.0.2.2')).statusCode).toBe(401)
    expect((await request(11, '192.0.2.2')).statusCode).toBe(429)
    expect((await db.query("SELECT count(*)::int AS c FROM access_log WHERE ip='192.0.2.2'")).rows[0].c).toBe(10)
    expect((await request(11, '127.0.0.1')).statusCode).toBe(401)
    for (let i = 20; i <= 31; i++) expect((await request(i, '172.17.0.1')).statusCode).toBe(401)
    for (let i = 1; i <= 5; i++) expect((await admin('POST', '/admin-api/login', { username: 'owner', password: 'bad' }, undefined, '192.0.2.99')).statusCode).toBe(401)
    expect((await admin('POST', '/admin-api/login', { username: 'owner', password: 'bad' }, undefined, '192.0.2.99')).statusCode).toBe(429)
    expect((await db.query("SELECT count(*)::int AS c FROM access_log WHERE ip='192.0.2.99'")).rows[0].c).toBe(5)
  })

  test('sets and renews strict web cookies, requires CSRF and revokes on logout', async () => {
    const reply = await login('alice', password, 'web')
    expect(reply.statusCode).toBe(200)
    expect(reply.json().token).toBeUndefined()
    const set = String(reply.headers['set-cookie'])
    for (const flag of ['__Host-ls_session=', 'HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/', 'Max-Age=2592000']) expect(set).toContain(flag)
    expect(set).not.toContain('Domain=')
    const cookie = set.split(';')[0]
    const headers = { host: 'app.test', cookie }
    expect((await app.inject({ url: '/api/auth/me', headers })).headers['set-cookie']).toBeTruthy()
    expect((await app.inject({ method: 'POST', url: '/api/auth/logout', headers })).statusCode).toBe(403)
    expect((await app.inject({ method: 'POST', url: '/api/auth/logout', headers: { ...headers, origin: config.publicOrigin, 'x-lestreaming': '1' } })).statusCode).toBe(204)
    expect((await app.inject({ url: '/api/auth/me', headers })).statusCode).toBe(401)
  })

  test('rejects expired sessions', async () => {
    const token = await desktop()
    await db.query("UPDATE sessions SET expires_at=now()-interval '1 second'")
    expect((await send('GET', '/api/auth/me', undefined, token)).statusCode).toBe(401)
  })

  test('caps user session sliding expiry at 90d web and 365d desktop (sec#8)', async () => {
    const web = await login('alice', password, 'web')
    const cookie = String(web.headers['set-cookie']).split(';')[0]
    const desktopToken = await desktop('bob')
    await db.query("UPDATE sessions SET created_at=now()-interval '89 days' WHERE client='web'")
    const webMe = await app.inject({ url: '/api/auth/me', headers: { host: 'app.test', cookie } })
    expect(webMe.statusCode).toBe(200)
    expect(String(webMe.headers['set-cookie'])).not.toContain('Max-Age=2592000')
    expect((await db.query("SELECT expires_at<=created_at+interval '90 days' AS capped FROM sessions WHERE client='web'")).rows[0].capped).toBe(true)
    await db.query("UPDATE sessions SET created_at=now()-interval '90 days 1 second', expires_at=now()+interval '1 day' WHERE client='web'")
    expect((await app.inject({ url: '/api/auth/me', headers: { host: 'app.test', cookie } })).statusCode).toBe(401)
    await db.query("UPDATE sessions SET created_at=now()-interval '364 days' WHERE client='desktop'")
    expect((await send('GET', '/api/auth/me', undefined, desktopToken)).statusCode).toBe(200)
    expect((await db.query("SELECT expires_at<=created_at+interval '365 days' AS capped FROM sessions WHERE client='desktop'")).rows[0].capped).toBe(true)
    await db.query("UPDATE sessions SET created_at=now()-interval '365 days 1 second', expires_at=now()+interval '1 day' WHERE client='desktop'")
    expect((await send('GET', '/api/auth/me', undefined, desktopToken)).statusCode).toBe(401)
  })

  test('secrets round trip encrypted, mask on either client and never return plain on web', async () => {
    const token = await desktop()
    const path = '/api/secrets/aiostreams:password'
    expect((await send('PUT', path, { value: 'fake-secret-1234' }, token)).statusCode).toBe(204)
    const stored = (await db.query('SELECT ciphertext, iv FROM secrets')).rows[0]
    expect(stored.ciphertext.equals(Buffer.from('fake-secret-1234'))).toBe(false)
    expect(stored.iv).toHaveLength(12)
    await send('PUT', path, { value: 'fake-secret-1234' }, token)
    expect((await db.query('SELECT iv FROM secrets')).rows[0].iv.equals(stored.iv)).toBe(false)
    expect((await send('GET', '/api/secrets/plain', undefined, token)).json()).toEqual({ 'aiostreams:password': 'fake-secret-1234' })
    const web = await login('alice', password, 'web')
    const headers = { host: 'app.test', cookie: String(web.headers['set-cookie']).split(';')[0] }
    expect((await app.inject({ url: '/api/secrets', headers })).json()).toEqual([{ name: 'aiostreams:password', masked: '••••1234', updatedAt: expect.any(Number) }])
    expect((await app.inject({ url: '/api/secrets/plain', headers })).statusCode).toBe(403)
    expect((await send('DELETE', path, undefined, token)).statusCode).toBe(204)
    expect((await send('GET', '/api/secrets', undefined, token)).json()).toEqual([])
  })

  test('scopes records, secrets and sessions to their owner', async () => {
    const alice = await desktop()
    const bob = await desktop('bob')
    await push(bob, op('bob', 10))
    expect((await pull(alice)).records).toEqual([])
    await push(alice, op('alice', 20))
    expect((await pull(bob)).records[0].value).toBe('bob')
    const path = '/api/secrets/tmdb:apiKey'
    await send('PUT', path, { value: 'fake-bob-secret' }, bob)
    expect((await send('GET', '/api/secrets/plain', undefined, alice)).json()).toEqual({})
    await send('PUT', path, { value: 'fake-alice-secret' }, alice)
    await send('DELETE', path, undefined, alice)
    expect((await send('GET', '/api/secrets/plain', undefined, bob)).json()).toEqual({ 'tmdb:apiKey': 'fake-bob-secret' })
    expect((await send('GET', '/api/auth/me', undefined, alice)).json().user.id).toBe(aliceId)
    expect((await send('POST', '/api/auth/logout', { userId: bobId, token: bob }, alice)).statusCode).toBe(204)
    expect((await send('GET', '/api/auth/me', undefined, bob)).json().user.id).toBe(bobId)
    expect((await app.inject({ url: '/api/auth/me', headers: { host: 'admin.test', authorization: `Bearer ${bob}` } })).statusCode).toBe(404)
  })

  test('requires TOTP on the admin host, manages users, and scopes session revocation', async () => {
    const credentials = { username: 'owner', password }
    const correct = generateSync({ secret })
    const wrong = correct === '000000' ? '000001' : '000000'
    expect((await admin('POST', '/admin-api/login', credentials)).statusCode).toBe(401)
    expect((await admin('POST', '/admin-api/login', { ...credentials, totp: wrong })).statusCode).toBe(401)
    const signedIn = await admin('POST', '/admin-api/login', { ...credentials, totp: correct })
    expect(signedIn.statusCode).toBe(204)
    expect((await admin('POST', '/admin-api/login', { ...credentials, totp: correct })).statusCode).toBe(401)
    const cookie = String(signedIn.headers['set-cookie']).split(';')[0]
    expect(cookie).toMatch(/^__Host-ls_admin=/)
    expect((await app.inject({ url: '/api/auth/me', headers: { host: 'app.test', cookie } })).statusCode).toBe(401)
    expect((await admin('POST', '/admin-api/users', { username: 'short', password: '12345' }, cookie)).statusCode).toBe(400)
    const created = await admin('POST', '/admin-api/users', { username: 'new', password, displayName: '  ' }, cookie)
    expect(created.statusCode).toBe(201)
    const { user, temporaryPassword } = created.json()
    expect(temporaryPassword).toBeUndefined()
    expect(user.displayName).toBe('new')
    expect((await login('new', password)).statusCode).toBe(200)
    const base = `/admin-api/users/${user.id}`
    expect((await admin('PATCH', base, { displayName: 'Aggiornato' }, cookie)).json().user.displayName).toBe('Aggiornato')
    const token = await desktop('bob')
    const sessions = (await admin('GET', `/admin-api/users/${bobId}/sessions`, undefined, cookie)).json()
    expect(sessions).toHaveLength(1)
    expect(sessions[0].tokenHash).toBeUndefined()
    expect((await admin('DELETE', `${base}/sessions/${sessions[0].id}`, undefined, cookie)).statusCode).toBe(404)
    expect((await admin('DELETE', `/admin-api/users/${bobId}/sessions/${sessions[0].id}`, undefined, cookie)).statusCode).toBe(204)
    expect((await send('GET', '/api/auth/me', undefined, token)).statusCode).toBe(401)
    expect((await admin('POST', `${base}/disable`, undefined, cookie)).statusCode).toBe(204)
    expect((await login('new', password)).statusCode).toBe(401)
    expect((await admin('POST', `${base}/enable`, undefined, cookie)).statusCode).toBe(204)
    const reset = (await admin('POST', `${base}/reset-password`, undefined, cookie)).json().temporaryPassword
    expect((await login('new', reset)).statusCode).toBe(200)
    expect((await admin('DELETE', base, { confirm: 'wrong' }, cookie)).statusCode).toBe(404)
    expect((await admin('DELETE', base, { confirm: 'new' }, cookie)).statusCode).toBe(204)
    const log = (await admin('GET', '/admin-api/access-log', undefined, cookie)).json()
    expect(log).toEqual(expect.arrayContaining([
      expect.objectContaining({ action: 'login', actorKind: 'admin', success: false }),
      ...['user:create', 'user:update', 'session:revoke', 'user:disable', 'user:enable', 'user:reset-password', 'user:delete']
        .map(action => expect.objectContaining({ action, actorKind: 'admin', usernameAttempted: 'owner', success: true }))
    ]))
  })

  test('pushes both LWW directions, preserves the server on ties, saves losers and deduplicates tombstones', async () => {
    const token = await desktop()
    const first = await push(token, op('first', 10))
    const second = await push(token, op('newer', 12), op('older', 11), op('tied', 12))
    expect(second.results.map(r => [r.status, r.record.value])).toEqual([['applied', 'newer'], ['superseded', 'newer'], ['superseded', 'newer']])
    expect(second.cursor).toBeGreaterThan(first.cursor)
    const tombstone = op(null, 13)
    const deleted = await push(token, tombstone, tombstone)
    expect(deleted.results.map(r => r.status)).toEqual(['applied', 'duplicate'])
    expect((await pull(token)).records[0]).toMatchObject({ value: null, deleted: true })
    const conflicts = (await db.query('SELECT losing_value FROM record_conflicts ORDER BY id')).rows
    expect(conflicts.map(r => r.losing_value)).toEqual(['first', 'older', 'tied', 'newer'])
  })

  test('paginates with no holes, including a 500-record page', async () => {
    const token = await desktop()
    await push(token, ...Array.from({ length: 500 }, (_, i) => op(i, 1, `item-${i}`)))
    await push(token, op(500, 1, 'item-500'))
    const page = await pull(token)
    expect(page.records).toHaveLength(500)
    expect(page.more).toBe(true)
    const next = await pull(token, page.cursor)
    expect(next.records.map(r => r.value)).toEqual([500])
    expect(next.more).toBe(false)
    expect(await pull(token, next.cursor)).toEqual({ records: [], cursor: next.cursor, more: false })
  })

  test('serializes two concurrent pushes on a previously absent key', async () => {
    const [one, two] = await Promise.all([desktop(), desktop()])
    await Promise.all([push(one, op('higher', 30)), push(two, op('lower', 10))])
    expect((await pull(one)).records.map(r => r.value)).toEqual(['higher'])
    expect((await db.query('SELECT losing_value FROM record_conflicts')).rows).toEqual([{ losing_value: 'lower' }])
  })

  test('streams sync changes only from another session on the same account', async () => {
    const browser = await login('alice', password, 'web')
    const cookie = String(browser.headers['set-cookie']).split(';')[0]
    const desktopAlice = await desktop()
    const desktopBob = await desktop('bob')
    const address = await app.listen({ port: 0, host: '127.0.0.1' })
    let http: ReturnType<typeof get> | undefined
    try {
      const response = await new Promise<IncomingMessage>((resolve, reject) => {
        http = get(`${address}/api/events`, { headers: { host: 'app.test', cookie }, signal: AbortSignal.timeout(3000) }, resolve)
        http.on('error', reject)
      })
      expect(response.statusCode).toBe(200)
      expect(response.headers['content-type']).toContain('text/event-stream')
      expect(response.headers['set-cookie']?.[0]).toContain('Max-Age=2592000')
      let frames = ''
      response.on('data', chunk => { frames += chunk.toString() })
      response.on('error', () => {})
      const own = await app.inject({ method: 'POST', url: '/api/sync/push', headers: {
        host: 'app.test', cookie, origin: config.publicOrigin, 'x-lestreaming': '1'
      }, payload: { ops: [op('web', 1)] } })
      expect(own.statusCode).toBe(200)
      await push(desktopBob, op('bob', 2))
      await sleep(50)
      expect(frames).not.toContain('sync:changed')
      const { cursor } = await push(desktopAlice, op('desktop', 3))
      await expect.poll(() => frames).toContain(`event: sync:changed\ndata: {"cursor":${cursor}}\n\n`)
    } finally { http?.destroy() }
  })

  test('caps admin session sliding expiry at eight hours and rejects expired idle sessions', async () => {
    const login = await admin('POST', '/admin-api/login', { username: 'owner', password, totp: generateSync({ secret }) })
    expect(login.statusCode).toBe(204)
    const cookie = String(login.headers['set-cookie']).split(';')[0]
    await db.query("UPDATE admin_sessions SET created_at=now()-interval '7 hours 59 minutes'")
    expect((await admin('GET', '/admin-api/me', undefined, cookie)).statusCode).toBe(200)
    expect((await db.query("SELECT expires_at=created_at+interval '8 hours' AS capped FROM admin_sessions")).rows[0].capped).toBe(true)
    await db.query("UPDATE admin_sessions SET expires_at=now()-interval '1 second'")
    expect((await admin('GET', '/admin-api/me', undefined, cookie)).statusCode).toBe(401)
  })

  test('housekeeping prunes expired sessions and old logs but retains recent rows and tombstones', async () => {
    const [one, two] = await Promise.all([desktop(), desktop()])
    await push(one, op('first', 1), op(null, 2))
    await db.query("UPDATE sessions SET expires_at=now()-interval '1 second' WHERE token_hash=$1", [tokenHash(two, config.sessionPepper)])
    await db.query(`UPDATE applied_ops SET created_at=now()-interval '31 days';
      UPDATE record_conflicts SET created_at=now()-interval '31 days';
      UPDATE access_log SET at=now()-interval '91 days' WHERE id=(SELECT min(id) FROM access_log)`)
    await housekeeping(db)
    expect(await pull(one)).toMatchObject({ records: [{ deleted: true }] })
    expect((await send('GET', '/api/auth/me', undefined, two)).statusCode).toBe(401)
    const count = await db.query(`SELECT (SELECT count(*)::int FROM applied_ops) AS applied,
      (SELECT count(*)::int FROM record_conflicts) AS conflicts, (SELECT count(*)::int FROM access_log) AS access`)
    expect(count.rows[0]).toEqual({ applied: 0, conflicts: 0, access: 1 })
  })

  test('rejects invalid collection, key, >500 ops and oversized JSON atomically before transaction (sec#6)', async () => {
    const token = await desktop()
    for (const bad of [{ ...op(1, 1), collection: 'unknown' }, { ...op(['x'], 1, 'list'), collection: 'searchHistory' }, op(1, 1, 'a'.repeat(301)), op('a'.repeat(256 * 1024), 1)]) {
      expect((await send('POST', '/api/sync/push', { ops: [op(1, 1, 'valid'), bad] }, token)).statusCode).toBe(400)
    }
    const over500 = await send('POST', '/api/sync/push', { ops: Array.from({ length: 501 }, (_, i) => op(i, 1, `over-${i}`)) }, token)
    expect(over500.statusCode).toBe(400)
    expect((await pull(token)).records).toEqual([])
  })

  test('caps SSE connections at 5 per user (closing oldest) and sends keep-alive without DB queries (sec#5)', async () => {
    const browser = await login('alice', password, 'web')
    const cookie = String(browser.headers['set-cookie']).split(';')[0]
    const desktopAlice = await desktop()
    const address = await app.listen({ port: 0, host: '127.0.0.1' })
    const opened: Array<{ req: ReturnType<typeof get>; res: IncomingMessage; closed: boolean; data: string }> = []
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    try {
      for (let i = 0; i < 6; i++) {
        const conn = await new Promise<{ req: ReturnType<typeof get>; res: IncomingMessage; closed: boolean; data: string }>((resolve, reject) => {
          const req = get(`${address}/api/events`, { headers: { host: 'app.test', cookie }, signal: AbortSignal.timeout(3000) }, (res) => {
            const item = { req, res, closed: false, data: '' }
            res.on('data', (c) => { item.data += c.toString() })
            res.on('close', () => { item.closed = true })
            res.on('error', () => { item.closed = true })
            resolve(item)
          })
          req.on('error', reject)
        })
        opened.push(conn)
      }
      await expect.poll(() => opened[0].closed).toBe(true)
      expect(opened.slice(1).every((c) => !c.closed)).toBe(true)

      const querySpy = vi.spyOn(db, 'query')
      vi.advanceTimersByTime(15_000)
      await expect.poll(() => opened[1].data).toContain(': keep-alive')
      expect(querySpy).not.toHaveBeenCalled()
      querySpy.mockRestore()

      const { cursor } = await push(desktopAlice, op('sse-5', 10))
      await expect.poll(() => opened[5].data).toContain(`{"cursor":${cursor}}`)
    } finally {
      vi.useRealTimers()
      for (const c of opened) c.req.destroy()
    }
  })

  test('clamps future clientUpdatedAt to server now + 5 min and logs a warning (sync#11)', async () => {
    const token = await desktop()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const before = Date.now()
      const futureTs = before + 24 * 60 * 60_000
      const res = await push(token, op('future-val', futureTs, 'clock-key'))
      const after = Date.now()
      expect(res.results[0].status).toBe('applied')
      expect(res.results[0].record.clientUpdatedAt).toBeGreaterThanOrEqual(before + 5 * 60_000)
      expect(res.results[0].record.clientUpdatedAt).toBeLessThanOrEqual(after + 5 * 60_000)
      expect(warn).toHaveBeenCalledTimes(1)
    } finally {
      warn.mockRestore()
    }
  })

  test('rejects unknown settings paths and wrong types on push before transaction (sync#13, sync#14)', async () => {
    const token = await desktop()
    const badSettings: Array<[string, unknown]> = [
      ['unknown.path', true],
      ['subtitles.size', { a: 1 }],
      ['aiostreams', 'not-an-object'],
      ['aiostreams.uuid', 'secret-uuid'],
      ['player.volume', 'loud'],
      ['player.hdr', 'yes'],
      ['searchHistory', 'not-array'],
      ['searchHistory', ['ok', 123]],
      ['tutorials.seen.home', 'true']
    ]
    for (const [key, value] of badSettings) {
      const res = await send('POST', '/api/sync/push', {
        ops: [
          op(1, 1, 'valid-before-bad'),
          { opId: randomUUID(), collection: 'settings', key, value, baseVersion: 0, clientUpdatedAt: 1 }
        ]
      }, token)
      expect(res.statusCode, key).toBe(400)
    }
    expect((await pull(token)).records).toEqual([])

    const okRes = await push(
      token,
      { opId: randomUUID(), collection: 'settings', key: 'searchHistory', value: ['dune'], baseVersion: 0, clientUpdatedAt: 1 },
      { opId: randomUUID(), collection: 'settings', key: 'tutorials.seen.home', value: true, baseVersion: 0, clientUpdatedAt: 1 },
      { opId: randomUUID(), collection: 'settings', key: 'player.muted', value: true, baseVersion: 0, clientUpdatedAt: 1 },
      { opId: randomUUID(), collection: 'settings', key: 'keys.traktClientId', value: 'cid', baseVersion: 0, clientUpdatedAt: 1 }
    )
    expect(okRes.results.every((r) => r.status === 'applied')).toBe(true)
  })
})
