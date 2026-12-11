import { afterAll, expect, test } from 'vitest'
import { Pool } from 'pg'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApp } from '../src/app'

const dir = mkdtempSync(join(tmpdir(), 'admin-routing-'))
writeFileSync(join(dir, 'index.html'), '<main>admin</main>')
process.env.ADMIN_DIST = dir
const db = new Pool()
const app = createApp(db, {
  publicOrigin: 'https://app.test', adminOrigin: 'https://admin.test',
  secretsKey: Buffer.alloc(32), sessionPepper: 'fake-test-pepper'
})
afterAll(async () => { await app.close(); await db.end(); rmSync(dir, { recursive: true, force: true }); delete process.env.ADMIN_DIST })

test('isolates hosts and sets security headers even on rejected requests', async () => {
  const admin = { host: 'admin.test' }
  expect((await app.inject({ url: '/', headers: admin })).body).toBe('<main>admin</main>')
  expect((await app.inject({ url: '/', headers: { host: 'app.test' } })).statusCode).toBe(404)
  const blocked = await app.inject({ url: '/api/auth/me', headers: admin, cookies: { '__Host-ls_session': 'fake' } })
  expect(blocked.statusCode).toBe(404)
  expect(blocked.headers['cache-control']).toBe('no-store')
  expect(blocked.headers['content-security-policy']).toContain("frame-ancestors 'none'")
  expect(blocked.headers['strict-transport-security']).toBe('max-age=31536000')
  expect(blocked.headers['x-content-type-options']).toBe('nosniff')
  expect(blocked.headers['referrer-policy']).toBe('no-referrer')
  expect((await app.inject({ method: 'POST', url: '/admin-api/login', headers: { host: 'app.test' } })).statusCode).toBe(404)
  expect((await app.inject({ url: '/admin-api/users', headers: admin, cookies: { '__Host-ls_session': 'fake' } })).statusCode).toBe(401)
  expect((await app.inject({ method: 'POST', url: '/api/rpc/example', headers: { host: 'app.test' } })).statusCode).toBe(501)
  const malformed = await app.inject({ method: 'POST', url: '/api/rpc/%zz', headers: { host: 'app.test' } })
  expect(malformed.statusCode).toBe(400)
  expect(malformed.headers['x-content-type-options']).toBe('nosniff')
  expect(malformed.body).not.toContain('%zz')
})

test('rejects cookie mutations without both exact origin and marker', async () => {
  for (const headers of [{ origin: 'https://evil.test', 'x-lestreaming': '1' }, { origin: 'https://app.test' }]) {
    const reply = await app.inject({ method: 'POST', url: '/api/auth/logout', headers: { host: 'app.test', ...headers }, cookies: { '__Host-ls_session': 'fake' } })
    expect(reply.statusCode).toBe(403)
  }
})
