import { Pool } from 'pg'
import sharp from 'sharp'
import { afterAll, beforeAll, beforeEach, describe, expect, inject, test } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { createApp } from '../src/app'
import { migrate } from '../src/db'
import { hashPassword } from '../src/security'

const databaseUrl = inject('databaseUrl')
const config = { publicOrigin: 'https://app.test', adminOrigin: 'https://admin.test', secretsKey: Buffer.alloc(32, 7), sessionPepper: 'fake-test-pepper' }
const password = 'fake-user-password'
let db: Pool
let app: FastifyInstance

const call = (method: 'GET' | 'PUT' | 'DELETE' | 'POST', url: string, token: string, payload?: object | Buffer, type?: string) =>
  app.inject({ method, url, payload, headers: { host: 'app.test', authorization: `Bearer ${token}`, ...(type && { 'content-type': type }) } })
async function desktop(username: string, pw = password): Promise<string> {
  const reply = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { username, password: pw, client: 'desktop' }, headers: { host: 'app.test' } })
  expect(reply.statusCode).toBe(200)
  return reply.json().token
}
// 600x300 PNG with EXIF so we can check the output is square, 256px and metadata-free.
const photo = () => sharp({ create: { width: 600, height: 300, channels: 3, background: '#c33' } }).withExif({ IFD0: { Copyright: 'secret-owner' } }).png().toBuffer()

describe.skipIf(!databaseUrl)('avatar and password change with real Postgres', () => {
  beforeAll(async () => { db = new Pool({ connectionString: databaseUrl! }); await migrate(db) })
  beforeEach(async () => {
    await app?.close()
    await db.query('TRUNCATE users, admins, access_log CASCADE')
    await db.query('INSERT INTO users (username,display_name,password_hash) VALUES ($1,$2,$5),($3,$4,$5)', ['alice', 'Alice', 'bob', 'Bob', await hashPassword(password)])
    app = createApp(db, config)
  })
  afterAll(async () => { await app?.close(); await db?.end() })

  test('rejects non-images even when named/typed as images, and oversize bodies', async () => {
    const token = await desktop('alice')
    for (const body of [Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), Buffer.from('<html>hi</html>'), Buffer.from('plain text.png')]) {
      expect((await call('PUT', '/api/account/avatar', token, body, 'image/png')).statusCode).toBe(415)
    }
    expect((await call('PUT', '/api/account/avatar', token, Buffer.from('<svg/>'), 'image/svg+xml')).statusCode).toBe(415)
    expect((await call('PUT', '/api/account/avatar', token, Buffer.alloc(5 * 1024 * 1024 + 1, 1), 'image/png')).statusCode).toBe(413)
    expect((await call('PUT', '/api/account/avatar', token, Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]), 'image/png')).statusCode).toBe(400)
    expect((await db.query('SELECT avatar_version FROM users WHERE username=$1', ['alice'])).rows[0].avatar_version).toBe(0)
  })

  test('stores a 256x256 WebP without EXIF, serves it only to its owner, and bumps the version', async () => {
    const [alice, bob] = [await desktop('alice'), await desktop('bob')]
    expect((await call('GET', '/api/account/avatar', alice)).statusCode).toBe(404)
    const put = await call('PUT', '/api/account/avatar', alice, await photo(), 'image/png')
    expect(put.statusCode).toBe(200)
    expect(put.json()).toEqual({ avatarVersion: 1 })
    const got = await call('GET', '/api/account/avatar', alice)
    expect(got.headers['content-type']).toBe('image/webp')
    expect(String(got.headers['cache-control'])).toContain('private')
    const meta = await sharp(got.rawPayload).metadata()
    expect([meta.format, meta.width, meta.height, meta.exif]).toEqual(['webp', 256, 256, undefined])
    expect(got.rawPayload.includes(Buffer.from('secret-owner'))).toBe(false)
    expect((await call('GET', '/api/auth/me', alice)).json().user.avatarVersion).toBe(1)
    // Bob has his own (empty) avatar; there is no way to address Alice's.
    expect((await call('GET', '/api/account/avatar', bob)).statusCode).toBe(404)
    expect((await app.inject({ method: 'GET', url: '/api/account/avatar', headers: { host: 'app.test' } })).statusCode).toBe(401)
    expect((await call('DELETE', '/api/account/avatar', alice)).statusCode).toBe(204)
    expect((await call('GET', '/api/account/avatar', alice)).statusCode).toBe(404)
    expect((await call('GET', '/api/auth/me', alice)).json().user.avatarVersion).toBe(0)
    const loginAfterDelete = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { username: 'alice', password, client: 'desktop' }, headers: { host: 'app.test' } })
    expect(loginAfterDelete.json().user.avatarVersion).toBe(0)
    expect((await db.query('SELECT avatar_version FROM users WHERE username=$1', ['alice'])).rows[0].avatar_version).toBe(2)
    const reput = await call('PUT', '/api/account/avatar', alice, await photo(), 'image/png')
    expect(reput.statusCode).toBe(200)
    expect(reput.json()).toEqual({ avatarVersion: 3 })
    expect((await call('GET', '/api/auth/me', alice)).json().user.avatarVersion).toBe(3)
  })

  test('scopes the image binary parser to PUT /api/account/avatar only', async () => {
    const token = await desktop('alice')
    const big = Buffer.alloc(5 * 1024 * 1024, 1)
    const loginRes = await app.inject({ method: 'POST', url: '/api/auth/login', payload: big, headers: { host: 'app.test', 'content-type': 'image/png' } })
    expect(loginRes.statusCode).toBe(415)
    const secretRes = await call('PUT', '/api/secrets/test-key', token, Buffer.from([0x89, 0x50, 0x4e, 0x47]), 'image/png')
    expect(secretRes.statusCode).toBe(415)
  })

  test('change password: wrong current, same password, validation, success revokes other sessions only', async () => {
    const [current, other] = [await desktop('alice'), await desktop('alice')]
    const change = (currentPassword: string, newPassword: string) => call('POST', '/api/auth/password', current, { currentPassword, newPassword })
    const wrong = await change('nope-nope', 'new-password-1')
    expect([wrong.statusCode, wrong.json()]).toEqual([400, { error: 'current-password-wrong' }])
    const same = await change(password, password)
    expect([same.statusCode, same.json()]).toEqual([400, { error: 'same-password' }])
    expect((await change(password, 'short')).statusCode).toBe(400)
    expect((await change(password, 'x'.repeat(257))).statusCode).toBe(400)
    expect((await change(password, 'new-password-1')).statusCode).toBe(204)
    expect((await call('GET', '/api/auth/me', current)).statusCode).toBe(200)
    expect((await call('GET', '/api/auth/me', other)).statusCode).toBe(401)
    const bobToken = await desktop('bob')
    expect((await call('GET', '/api/auth/me', bobToken)).statusCode).toBe(200)
    expect((await app.inject({ method: 'POST', url: '/api/auth/login', payload: { username: 'alice', password, client: 'desktop' }, headers: { host: 'app.test' } })).statusCode).toBe(401)
    await desktop('alice', 'new-password-1')
    expect((await db.query("SELECT count(*)::int AS c FROM access_log WHERE action='password-change' AND success")).rows[0].c).toBe(1)
  })

  test('change password locks after repeated wrong current passwords even across rotating IPs', async () => {
    const token = await desktop('alice')
    for (let i = 0; i < 5; i++) {
      const res = await app.inject({
        method: 'POST', url: '/api/auth/password', remoteAddress: '127.0.0.1',
        payload: { currentPassword: 'bad-bad', newPassword: 'new-password-1' },
        headers: { host: 'app.test', authorization: `Bearer ${token}`, 'cf-connecting-ip': `198.51.100.${i + 1}` }
      })
      expect(res.statusCode).toBe(400)
    }
    const locked = await app.inject({
      method: 'POST', url: '/api/auth/password', remoteAddress: '127.0.0.1',
      payload: { currentPassword: password, newPassword: 'new-password-1' },
      headers: { host: 'app.test', authorization: `Bearer ${token}`, 'cf-connecting-ip': '198.51.100.99' }
    })
    expect(locked.statusCode).toBe(429)
  })
})
