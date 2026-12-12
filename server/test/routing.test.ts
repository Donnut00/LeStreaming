import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, expect, test } from 'vitest'
import { Pool } from 'pg'
import { createApp } from '../src/app'

const cfg = {
  publicOrigin: 'https://app.test', adminOrigin: 'https://admin.test',
  secretsKey: Buffer.alloc(32), sessionPepper: 'fake-test-pepper'
}
const db = new Pool()
afterAll(async () => { await db.end() })

test('isolates hosts and sets security headers even on rejected requests', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'admin-routing-'))
  writeFileSync(join(dir, 'index.html'), '<main>admin</main>')
  const prevAdmin = process.env.ADMIN_DIST
  process.env.ADMIN_DIST = dir
  const app = createApp(db, cfg)
  try {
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
    expect((await app.inject({ method: 'POST', url: '/api/rpc/example', headers: { host: 'app.test' } })).statusCode).toBe(401)
    const malformed = await app.inject({ method: 'POST', url: '/api/rpc/%zz', headers: { host: 'app.test' } })
    expect(malformed.statusCode).toBe(400)
    expect(malformed.headers['x-content-type-options']).toBe('nosniff')
    expect(malformed.body).not.toContain('%zz')
    const health = await app.inject({ url: '/api/health', headers: { host: '127.0.0.1:4100' } })
    expect(health.statusCode).toBe(200)
    expect(health.json()).toEqual({ ok: true })
  } finally {
    if (prevAdmin === undefined) delete process.env.ADMIN_DIST
    else process.env.ADMIN_DIST = prevAdmin
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('rejects cookie mutations without both exact origin and marker', async () => {
  const app = createApp(db, cfg)
  try {
    for (const headers of [{ origin: 'https://evil.test', 'x-lestreaming': '1' }, { origin: 'https://app.test' }]) {
      const reply = await app.inject({ method: 'POST', url: '/api/auth/logout', headers: { host: 'app.test', ...headers }, cookies: { '__Host-ls_session': 'fake' } })
      expect(reply.statusCode).toBe(403)
    }
  } finally { await app.close() }
})

test('serves web build with SPA fallback and cache headers on public host only, never on admin host', async () => {
  const distDir = mkdtempSync(join(tmpdir(), 'ls-web-dist-'))
  const adminDir = mkdtempSync(join(tmpdir(), 'ls-admin-dist-'))
  mkdirSync(join(distDir, 'assets'), { recursive: true })
  writeFileSync(join(distDir, 'index.html'), '<!doctype html><html><body>LeStreaming Web</body></html>')
  writeFileSync(join(distDir, 'assets', 'main-abc12345.js'), 'console.log(1)')
  writeFileSync(join(adminDir, 'index.html'), 'Accesso amministratore')
  const prevWeb = process.env['WEB_DIST']
  const prevAdmin = process.env['ADMIN_DIST']
  process.env['WEB_DIST'] = distDir
  process.env['ADMIN_DIST'] = adminDir
  const staticApp = createApp(db, cfg)
  try {
    const root = await staticApp.inject({ url: '/', headers: { host: 'app.test' } })
    expect(root.statusCode).toBe(200)
    expect(root.headers['cache-control']).toBe('no-cache')
    expect(root.body).toContain('LeStreaming Web')

    const spa = await staticApp.inject({ url: '/library/tt123', headers: { host: 'app.test' } })
    expect(spa.statusCode).toBe(200)
    expect(spa.headers['cache-control']).toBe('no-cache')
    expect(spa.body).toContain('LeStreaming Web')

    const asset = await staticApp.inject({ url: '/assets/main-abc12345.js', headers: { host: 'app.test' } })
    expect(asset.statusCode).toBe(200)
    expect(asset.headers['cache-control']).toBe('public, max-age=31536000, immutable')
    expect(asset.body).toBe('console.log(1)')

    expect((await staticApp.inject({ url: '/assets/missing-deadbeef.js', headers: { host: 'app.test' } })).statusCode).toBe(404)
    expect((await staticApp.inject({ url: '/api/nonexistent', headers: { host: 'app.test' } })).statusCode).toBe(404)

    const adminRoot = await staticApp.inject({ url: '/', headers: { host: 'admin.test' } })
    expect(adminRoot.statusCode).toBe(200)
    expect(adminRoot.body).toBe('Accesso amministratore')
    const adminSpa = await staticApp.inject({ url: '/library/tt123', headers: { host: 'admin.test' } })
    expect(adminSpa.statusCode).toBe(200)
    expect(adminSpa.body).toBe('Accesso amministratore')
    expect((await staticApp.inject({ url: '/assets/main-abc12345.js', headers: { host: 'admin.test' } })).statusCode).toBe(404)
  } finally {
    if (prevWeb === undefined) delete process.env['WEB_DIST']
    else process.env['WEB_DIST'] = prevWeb
    if (prevAdmin === undefined) delete process.env['ADMIN_DIST']
    else process.env['ADMIN_DIST'] = prevAdmin
    await staticApp.close()
    rmSync(distDir, { recursive: true, force: true })
    rmSync(adminDir, { recursive: true, force: true })
  }
})
