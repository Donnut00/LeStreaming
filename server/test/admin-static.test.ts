import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Fastify from 'fastify'
import { expect, it } from 'vitest'
import { registerAdminStatic } from '../src/admin-static'

it('serves the admin SPA only on its host, without intercepting API paths', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'admin-static-'))
  const app = Fastify()
  try {
    await mkdir(join(dir, 'assets'))
    await writeFile(join(dir, 'index.html'), '<main>admin</main>')
    await writeFile(join(dir, 'assets', 'app.js'), 'export {}')
    registerAdminStatic(app, 'admin.example', dir)
    expect((await app.inject({ url: '/', headers: { host: 'admin.example' } })).body).toContain('<main>admin</main>')
    expect((await app.inject({ url: '/users', headers: { host: 'admin.example' } })).headers['cache-control']).toBe('no-cache')
    expect((await app.inject({ url: '/assets/app.js', headers: { host: 'admin.example' } })).headers['content-type']).toContain('javascript')
    expect((await app.inject({ url: '/admin-api/missing', headers: { host: 'admin.example' } })).statusCode).toBe(404)
    expect((await app.inject({ url: '/', headers: { host: 'public.example' } })).statusCode).toBe(404)
  } finally {
    await app.close()
    await rm(dir, { recursive: true, force: true })
  }
})
