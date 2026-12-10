import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import type { MetaDetail, MetaPreview } from '@shared/types'
import { createLibrary } from './index'

const preview = (id: string): MetaPreview => ({ id, type: 'movie', name: 'Le Ali della Libertà', poster: 'https://example.test/p.jpg' })

async function withLibrary(
  run: (library: ReturnType<typeof createLibrary>, ctx: { dir: string; changed: ReturnType<typeof vi.fn> }) => Promise<void>,
  opts?: { metaGet?: (type: string, id: string) => Promise<MetaDetail> }
): Promise<void> {
  const dir = await mkdtemp(join(process.env['TMPDIR'] ?? tmpdir(), 'ls-lib-'))
  const changed = vi.fn()
  const meta = {
    get: opts?.metaGet ?? (async () => { throw new Error('offline') }),
    resolveTmdbId: async () => null,
    resolveImdbId: async (_type: string, id: string) => id === 'tmdb:movie:278' ? 'tt0111161' : id === 'tmdb:series:1399' ? 'tt0944947' : null
  }
  try { await run(createLibrary({ filePath: join(dir, 'library.json'), meta: meta as never, changed, now: () => 1_000_000 }), { dir, changed }) }
  finally { await rm(dir, { recursive: true, force: true }) }
}

it('watch later stores the canonical id and deduplicates tmdb:* and tt aliases (core#10)', async () => {
  await withLibrary(async (library) => {
    const first = await library.addWatchLater(preview('tmdb:movie:278'))
    expect(first.map((item) => item.id)).toEqual(['tt0111161'])
    const second = await library.addWatchLater(preview('tt0111161'))
    expect(second).toHaveLength(1)
    expect(await library.removeWatchLater('tmdb:movie:278')).toEqual([])
  })
})

it('markUnwatched also clears the saved progress (core#9)', async () => {
  await withLibrary(async (library) => {
    const item = preview('tt1')
    await library.saveProgress({ progress: { type: 'movie', videoId: 'tt1', metaId: 'tt1', positionSec: 95, durationSec: 100, updatedAt: 999_000 }, meta: item })
    expect(await library.getProgressForMeta('tt1')).toHaveLength(1)
    await library.markUnwatched('tt1', 'tt1')
    expect(await library.getProgressForMeta('tt1')).toEqual([])
  })
})

it('ratings: sets, normalizes tmdb->tt, caches meta preview, lists, removes, and validates stars', async () => {
  await withLibrary(async (library, { changed }) => {
    await expect(library.setRating({ metaId: 'tt0111161', stars: 0 as never })).rejects.toThrow()
    await expect(library.setRating({ metaId: 'tt0111161', stars: 6 as never })).rejects.toThrow()
    await expect(library.setRating({ metaId: 'tt0111161', stars: 3.5 as never })).rejects.toThrow()

    const titleRating = await library.setRating({ metaId: 'tmdb:movie:278', stars: 5, meta: preview('tmdb:movie:278') })
    expect(titleRating).toMatchObject({ id: 'tt0111161', metaId: 'tt0111161', kind: 'title', stars: 5, meta: { id: 'tt0111161', name: 'Le Ali della Libertà', poster: 'https://example.test/p.jpg' } })
    expect(changed).toHaveBeenCalledWith('tt0111161')

    const epRating = await library.setRating({ metaId: 'tmdb:series:1399', videoId: 'tt0944947:1:1', stars: 4, season: 1, episode: 1 })
    expect(epRating).toMatchObject({ id: 'tt0944947:1:1', metaId: 'tt0944947', kind: 'episode', stars: 4, season: 1, episode: 1 })

    expect(await library.getRatings('tmdb:movie:278')).toHaveLength(1)
    expect(await library.getRatings('tt0944947')).toHaveLength(1)
    expect(await library.getTitleRatings()).toMatchObject([{ id: 'tt0111161', stars: 5 }])

    expect(await library.setRating({ metaId: 'tt0111161', stars: null })).toBeNull()
    expect(await library.getTitleRatings()).toEqual([])
  })
})

it('ratings: migrates legacy library.json without ratings map', async () => {
  const dir = await mkdtemp(join(process.env['TMPDIR'] ?? tmpdir(), 'ls-lib-mig-'))
  const filePath = join(dir, 'library.json')
  await writeFile(filePath, JSON.stringify({ schemaVersion: 1, data: { progress: {}, peaks: {}, recent: {}, watched: {}, watchLater: [], history: [], meta: {} } }), 'utf8')
  const meta = { get: async () => { throw new Error('offline') }, resolveTmdbId: async () => null, resolveImdbId: async () => null }
  try {
    const library = createLibrary({ filePath, meta: meta as never, changed: () => {}, now: () => 1_000_000 })
    expect(await library.getTitleRatings()).toEqual([])
    expect(await library.getRatings('tt1')).toEqual([])
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

it('stats: markSeasonWatched stores episode runtimeSec from meta and getStats backfills lazily', async () => {
  let resolveMeta = false
  const metaGet = async (_type: string, id: string): Promise<MetaDetail> => {
    if (!resolveMeta) throw new Error('offline')
    return {
      id, type: 'series', name: 'Show', description: '',
      videos: [
        { id: 'tt9:1:1', season: 1, episode: 1, title: 'E1', runtimeMin: 50 },
        { id: 'tt9:1:2', season: 1, episode: 2, title: 'E2', runtimeMin: 60 }
      ]
    }
  }
  await withLibrary(async (library) => {
    await library.markSeasonWatched('tt9', 1, ['tt9:1:1', 'tt9:1:2'])
    // Offline at mark time: falls back to default 45 min each = 5400s
    expect(await library.getStats()).toMatchObject({ episodesCount: 2, totalWatchSec: 2 * 45 * 60 })
    // Now meta is reachable: getStats lazily resolves and persists runtimes
    resolveMeta = true
    expect(await library.getStats()).toMatchObject({ episodesCount: 2, totalWatchSec: (50 + 60) * 60 })
  }, { metaGet })
})
