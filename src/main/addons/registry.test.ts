import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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
