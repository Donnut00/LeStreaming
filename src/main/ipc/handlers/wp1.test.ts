import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS } from '@shared/types'
import { redactWith } from '../../redact'
import { createWp1Module, publicAddon } from './wp1'

it('connects private addon storage, IPC paging and the player library', async () => {
  const userDataDir = await mkdtemp(join(process.env['TMPDIR'] ?? tmpdir(), 'ls-wp1-'))
  const emit = vi.fn()
  const videoId = 'tt1:1:1'
  const item = { id: 'tt1', type: 'series' as const, name: 'Test' }
  const next = { id: 'tt1:1:2', season: 1, episode: 2, name: 'Due' }
  const request = async (input: string): Promise<Response> => {
    const path = new URL(input).pathname
    if (path === '/private-token/manifest.json') return Response.json({ id: 'custom', name: 'Custom', version: '1', resources: [], types: [], catalogs: [] })
    if (path.includes('/catalog/series/top/')) return Response.json({ metas: [item] })
    if (path === '/meta/series/tt1.json') return Response.json({ meta: { ...item, poster: 'https://example.test/1.jpg', videos: [{ id: videoId, season: 1, episode: 1, name: 'Uno' }, next] } })
    return new Response(null, { status: 503 })
  }
  const create = () => createWp1Module({ userDataDir, request, settings: { get: () => DEFAULT_SETTINGS }, secrets: { get: () => null }, emit })
  try {
    const { handlers, services } = create()
    const installed = await handlers.addonsInstall!('https://example.test/private-token/manifest.json')
    expect(installed.manifestUrl).toBe('')
    expect((await services.registry.list()).find((a) => a.id === installed.id)?.manifestUrl).toContain('private-token')
    const rows = await handlers.catalogsListRows!()
    expect(new Set(rows.map((row) => row.addonId))).toEqual(new Set(['com.linvo.cinemeta']))
    const row = rows.find((r) => r.type === 'series' && r.catalogId === 'top')!
    await expect(handlers.catalogsLoadPage!(row.key, 0)).resolves.toMatchObject({ hasMore: true, nextSkip: 1, items: [item] })
    await expect(handlers.catalogsLoadPage!(row.key, 1)).resolves.toEqual({ hasMore: false, nextSkip: 2, items: [] })
    await services.library.saveProgress({ progress: { type: 'series', videoId, metaId: 'tt1', positionSec: 90, durationSec: 100, updatedAt: Date.now() }, meta: item })
    const restarted = create().handlers
    await expect(restarted.libraryGetWatchedForMeta!('tt1')).resolves.toMatchObject([{ videoId }])
    await expect(restarted.libraryGetContinueWatching!()).resolves.toMatchObject([{ videoId: next.id, nextEpisode: { title: 'Due' } }])
    await expect(restarted.libraryGetStats!()).resolves.toMatchObject({ totalWatchSec: 100, episodesCount: 1 })
    await restarted.librarySetRating!({ metaId: 'tt1', score: 8.7, meta: item })
    await expect(restarted.libraryGetRatings!('tt1')).resolves.toMatchObject([{ id: 'tt1', score: 8.7 }])
    await expect(restarted.libraryGetTitleRatings!()).resolves.toMatchObject([{ id: 'tt1', score: 8.7 }])
    await restarted.libraryMarkUnwatched!('tt1', videoId)
    await expect(restarted.libraryGetHistory!()).resolves.toEqual([])
    await expect(restarted.libraryGetStats!()).resolves.toMatchObject({ totalWatchSec: 0, episodesCount: 0 })
    expect(emit).toHaveBeenCalledWith('library:changed', { metaId: 'tt1' })
  } finally {
    await rm(userDataDir, { recursive: true, force: true })
  }
})

it('scrubs configured secrets from the public addon manifest text (N04)', () => {
  const addon = { id: 'a', manifestUrl: 'https://t.test/KEY123456/manifest.json', manifest: { id: 'a', name: 'A', version: '1', description: 'open https://t.test/KEY123456 now', types: [], resources: [], catalogs: [] }, enabled: true, order: 0, kind: 'stremio', configurable: false } as const
  const pub = publicAddon(addon as never, redactWith(['https://t.test/KEY123456']))
  expect(pub.manifestUrl).toBe('')
  expect(JSON.stringify(pub)).not.toContain('KEY123456')
})
