import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import type { MetaPreview } from '@shared/types'
import { createLibrary } from './index'

const preview = (id: string): MetaPreview => ({ id, type: 'movie', name: 'Le Ali della Libertà' })

async function withLibrary(run: (library: ReturnType<typeof createLibrary>) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(join(process.env['TMPDIR'] ?? tmpdir(), 'ls-lib-'))
  const meta = { get: async () => { throw new Error('offline') }, resolveTmdbId: async () => null, resolveImdbId: async (_type: string, id: string) => id === 'tmdb:movie:278' ? 'tt0111161' : null }
  try { await run(createLibrary({ filePath: join(dir, 'library.json'), meta: meta as never, changed: () => {}, now: () => 1_000_000 })) }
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
