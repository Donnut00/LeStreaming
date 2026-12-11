import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import type { MetaDetail, MetaPreview } from '@shared/types'
import { createLibrary } from './index'

const preview = (id: string): MetaPreview => ({ id, type: 'movie', name: 'Le Ali della Libertà', poster: 'https://example.test/p.jpg' })

async function withLibrary(
  run: (library: ReturnType<typeof createLibrary>, ctx: { dir: string; changed: ReturnType<typeof vi.fn> }) => Promise<void>,
  opts?: { metaGet?: (type: string, id: string) => Promise<MetaDetail>; initialData?: unknown }
): Promise<void> {
  const dir = await mkdtemp(join(process.env['TMPDIR'] ?? tmpdir(), 'ls-lib-'))
  const changed = vi.fn()
  const meta = {
    get: opts?.metaGet ?? (async () => { throw new Error('offline') }),
    resolveTmdbId: async () => null,
    resolveImdbId: async (_type: string, id: string) => id === 'tmdb:movie:278' ? 'tt0111161' : id === 'tmdb:series:1399' ? 'tt0944947' : null
  }
  try {
    const filePath = join(dir, 'library.json')
    if (opts?.initialData !== undefined) await writeFile(filePath, JSON.stringify({ schemaVersion: 1, data: opts.initialData }), 'utf8')
    await run(createLibrary({ filePath, meta: meta as never, changed, now: () => 1_000_000 }), { dir, changed })
  } finally { await rm(dir, { recursive: true, force: true }) }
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

it.each([0.99, 10.01, NaN, Infinity, -Infinity, '8.7', undefined])('ratings: rejects invalid score %s', async (score) => {
  await withLibrary(async (library, { changed }) => {
    await expect(library.setRating({ metaId: 'tt0111161', score: score as number })).rejects.toThrow('Valutazione non valida: scegli un voto da 1 a 10')
    expect(changed).not.toHaveBeenCalled()
  })
})

it.each([1, 10])('ratings: accepts the boundary score %s', async (score) => {
  await withLibrary(async (library) => {
    expect(await library.setRating({ metaId: 'tt1', score })).toMatchObject({ score })
  })
})

it('ratings: rounds scores, canonicalizes IDs, lists and removes ratings', async () => {
  await withLibrary(async (library, { changed }) => {
    const titleRating = await library.setRating({ metaId: 'tmdb:movie:278', score: 8.67, meta: preview('tmdb:movie:278') })
    expect(titleRating).toMatchObject({ id: 'tt0111161', metaId: 'tt0111161', kind: 'title', score: 8.7, meta: { id: 'tt0111161', name: 'Le Ali della Libertà', poster: 'https://example.test/p.jpg' } })
    expect(changed).toHaveBeenCalledWith('tt0111161')

    const epRating = await library.setRating({ metaId: 'tmdb:series:1399', videoId: 'tt0944947:1:1', score: 7.24, season: 1, episode: 1 })
    expect(epRating).toMatchObject({ id: 'tt0944947:1:1', metaId: 'tt0944947', kind: 'episode', score: 7.2, season: 1, episode: 1 })

    expect(await library.getRatings('tmdb:movie:278')).toHaveLength(1)
    expect(await library.getRatings('tt0944947')).toHaveLength(1)
    expect(await library.getTitleRatings()).toMatchObject([{ id: 'tt0111161', score: 8.7 }])

    expect(await library.setRating({ metaId: 'tt0111161', score: null })).toBeNull()
    expect(await library.getTitleRatings()).toEqual([])
  })
})

it('ratings: persists migrated title and episode scores without legacy stars', async () => {
  const title = { id: 'tt1', metaId: 'tt1', kind: 'title', ratedAt: 500, meta: preview('tt1') }
  const episode = { id: 'tt2:1:1', metaId: 'tt2', kind: 'episode', season: 1, episode: 1, ratedAt: 600 }
  const modern = { id: 'tt3', metaId: 'tt3', kind: 'title', ratedAt: 700, score: 8.7 }
  await withLibrary(async (library, { dir }) => {
    const file = join(dir, 'library.json')
    expect(await library.getRatings('tt1')).toEqual([{ ...title, score: 10 }])
    expect(await library.getRatings('tt2')).toEqual([{ ...episode, score: 2 }])
    expect(await library.getRatings('tt3')).toEqual([modern])
    await library.flush()
    expect(JSON.parse(await readFile(file, 'utf8')).data.ratings).toEqual({
      tt1: { ...title, score: 10 }, [episode.id]: { ...episode, score: 2 }, tt3: modern
    })
  }, { initialData: { ratings: { tt1: { ...title, stars: 5 }, [episode.id]: { ...episode, stars: 1 }, tt3: modern } } })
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
