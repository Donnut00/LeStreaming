import { describe, expect, it } from 'vitest'
import type { HistoryItem } from '@shared/types'
import { groupHistory } from './history'

const h = (metaId: string, videoId: string, watchedAt: number, type: 'movie' | 'series' = 'series'): HistoryItem => ({
  metaId, videoId, type, title: metaId.toUpperCase(), watchedAt
})

describe('groupHistory', () => {
  it('groups series and orders newest first', () => {
    const g = groupHistory([h('a', 'a:1:1', 10), h('a', 'a:1:2', 30), h('m', 'm', 20, 'movie'), h('a', 'a:1:2', 31)])
    expect(g.map((x) => x.metaId)).toEqual(['a', 'm'])
    expect(g[0].episodesWatched).toBe(2)
    expect(g[0].lastWatchedAt).toBe(31)
    expect(g[1].episodesWatched).toBe(1)
  })
})
