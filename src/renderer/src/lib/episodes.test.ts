import { describe, expect, it } from 'vitest'
import type { Episode, Progress } from '@shared/types'
import {
  episodeLongLabel,
  groupSeasons,
  nextEpisodeToPlay,
  resolveEpisode,
  resumePosition,
  seasonLabel,
  videoIdToCode,
  videoIdToLongLabel,
  watchedSummary
} from './episodes'

const NOW = Date.parse('2026-06-01T00:00:00Z')
const ep = (season: number, episode: number, released?: string): Episode => ({
  id: `tt1:${season}:${episode}`,
  season,
  episode,
  title: `E${episode}`,
  released
})
const prog = (e: Episode, positionSec: number, updatedAt = 1): Progress => ({
  videoId: e.id,
  metaId: 'tt1',
  type: 'series',
  positionSec,
  durationSec: 3000,
  updatedAt
})

const videos = [ep(1, 2), ep(1, 1), ep(2, 1), ep(0, 1), ep(2, 2, '2030-01-01T00:00:00Z')]

describe('groupSeasons', () => {
  it('sorts, puts specials last', () => {
    const g = groupSeasons(videos)
    expect(g.map((x) => x.season)).toEqual([1, 2, 0])
    expect(g[0].episodes.map((e) => e.episode)).toEqual([1, 2])
  })
  it('handles undefined', () => expect(groupSeasons(undefined)).toEqual([]))
  it('labels', () => {
    expect(seasonLabel(0)).toBe('Speciali')
    expect(seasonLabel(3)).toBe('Stagione 3')
  })
})

describe('watchedSummary', () => {
  it('counts only released regular episodes', () => {
    const s = watchedSummary(videos, new Set([ep(1, 1).id, ep(0, 1).id]), NOW)
    expect(s).toEqual({ watched: 1, total: 3, remaining: 2 })
  })
})

describe('resumePosition', () => {
  it('ignores tiny, finished or missing progress', () => {
    expect(resumePosition(undefined)).toBe(0)
    expect(resumePosition(prog(ep(1, 1), 10))).toBe(0)
    expect(resumePosition(prog(ep(1, 1), 2800))).toBe(0)
    expect(resumePosition(prog(ep(1, 1), 1395.7))).toBe(1395)
  })
})

describe('nextEpisodeToPlay', () => {
  it('starts at the first episode when nothing is watched', () => {
    expect(nextEpisodeToPlay(videos, new Set(), [], NOW)?.episode.id).toBe('tt1:1:1')
  })
  it('picks the next after the last watched', () => {
    const n = nextEpisodeToPlay(videos, new Set(['tt1:1:1']), [], NOW)
    expect(n?.episode.id).toBe('tt1:1:2')
  })
  it('prefers the in-progress episode (most recent)', () => {
    const n = nextEpisodeToPlay(
      videos,
      new Set(['tt1:1:1']),
      [prog(ep(1, 2), 600, 5), prog(ep(2, 1), 900, 9)],
      NOW
    )
    expect(n?.episode.id).toBe('tt1:2:1')
    expect(n?.resumeSec).toBe(900)
  })
  it('skips unreleased episodes and flags rewatch when all watched', () => {
    const all = new Set(['tt1:1:1', 'tt1:1:2', 'tt1:2:1'])
    const n = nextEpisodeToPlay(videos, all, [], NOW)
    expect(n?.rewatch).toBe(true)
    expect(n?.episode.id).toBe('tt1:1:1')
  })
  it('null without episodes', () => expect(nextEpisodeToPlay([], new Set(), [])).toBeNull())
  it('returns null when only future/unreleased episodes exist', () => {
    const futureOnly = [ep(1, 1, '2030-01-01T00:00:00Z'), ep(1, 2, '2030-02-01T00:00:00Z')]
    expect(nextEpisodeToPlay(futureOnly, new Set(), [], NOW)).toBeNull()
  })
})

describe('resolveEpisode', () => {
  it('matches by exact id or season/episode fallback for migrated ids', () => {
    expect(resolveEpisode(videos, 'tt1:2:1')?.id).toBe('tt1:2:1')
    expect(resolveEpisode(videos, 'tmdb:series:99:2:1')?.id).toBe('tt1:2:1')
    expect(resolveEpisode(videos, 'tmdb:series:99:9:9')).toBeUndefined()
  })
})

describe('videoIdToCode & long labels', () => {
  it('parses series ids', () => {
    expect(videoIdToCode('tt123:2:3')).toBe('S2 E3')
    expect(videoIdToCode('tmdb:series:55:1:10')).toBe('S1 E10')
    expect(videoIdToCode('tt123')).toBeUndefined()
    expect(videoIdToCode('tmdb:movie:55')).toBeUndefined()
    expect(episodeLongLabel({ season: 2, episode: 3 })).toBe('Stagione 2, episodio 3')
    expect(videoIdToLongLabel('tt123:2:3')).toBe('Stagione 2, episodio 3')
  })
})
