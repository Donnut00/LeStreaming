import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readFileSync, writeFileSync } from 'node:fs'
import { expect, it, vi } from 'vitest'
import { createAddonRegistry as create } from './registry'

it('seeds offline, keeps order and enabled on replacement, and persists removal', async () => {
  const dir = await mkdtemp(join(process.env['TMPDIR'] ?? tmpdir(), 'ls-addons-'))
  try {
    const filePath = join(dir, 'addons.json')
    const changed = vi.fn()
    const fetchManifest = vi.fn(async () => { throw new Error('offline') })
    const registry = create({ filePath, fetchManifest, changed })
    const ids = (await registry.list()).map((a) => a.id)
    expect(ids).toEqual(['com.linvo.cinemeta', 'lestreaming.tmdb', 'lestreaming.trakt', 'org.stremio.opensubtitlesv3'])
    const fetchCustom = async () => ({ id: 'my-addon', name: 'Test', version: '1', types: [], resources: [], catalogs: [] })
    const custom = create({ filePath, fetchManifest: fetchCustom, changed })
    await custom.installFromUrl('https://example.test/one/manifest.json')
    await custom.toggle('my-addon', false)
    await custom.reorder(['my-addon', 'my-addon', ids[2]])
    await expect(custom.installFromUrl('https://example.test/two/manifest.json')).resolves.toMatchObject({ order: 0, enabled: false })
    expect((await custom.list()).map((a) => a.id)).toEqual(['my-addon', ids[2], ids[0], ids[1], ids[3]])
    await custom.remove(ids[0])
    expect((await create({ filePath, fetchManifest, changed }).list()).map((a) => a.id)).not.toContain(ids[0])
    expect(fetchManifest).toHaveBeenCalledTimes(2)
    expect(changed).toHaveBeenCalled()
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

it('encrypts manifest URLs at rest, keeps plaintext in memory and migrates legacy plaintext files (core#15)', async () => {
  const dir = await mkdtemp(join(process.env['TMPDIR'] ?? tmpdir(), 'ls-addons-'))
  try {
    const filePath = join(dir, 'addons.json')
    const crypto = { isAvailable: () => true, encrypt: (plain: string) => Buffer.from(plain).reverse().toString('base64'), decrypt: (cipher: string) => Buffer.from(cipher, 'base64').reverse().toString() }
    const url = 'https://torrentio.test/alldebrid=SECRETKEY/manifest.json'
    const fetchManifest = async () => ({ id: 'tor', name: 'T', version: '1', types: [], resources: [], catalogs: [] })
    const registry = create({ filePath, fetchManifest, changed: vi.fn(), crypto })
    await registry.installFromUrl(url)
    expect(readFileSync(filePath, 'utf8')).not.toContain('SECRETKEY')
    expect((await create({ filePath, fetchManifest, changed: vi.fn(), crypto }).list()).find((a) => a.id === 'tor')?.manifestUrl).toBe(url)
    // legacy plaintext file (schemaVersion 1) is read and re-written encrypted
    const legacy = join(dir, 'legacy.json')
    writeFileSync(legacy, JSON.stringify({ schemaVersion: 1, data: [{ id: 'tor', manifestUrl: url, manifest: { id: 'tor', name: 'T', version: '1', types: [], resources: [], catalogs: [] }, enabled: true, order: 0, kind: 'stremio', configurable: false }] }))
    const migrated = create({ filePath: legacy, fetchManifest, changed: vi.fn(), crypto })
    expect((await migrated.list())[0].manifestUrl).toBe(url)
    await migrated.flush()
    expect(readFileSync(legacy, 'utf8')).not.toContain('SECRETKEY')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
