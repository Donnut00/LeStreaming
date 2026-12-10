import { describe, expect, it, vi } from 'vitest'
import type { LeApi } from '@shared/ipc'
import type { Rating } from '@shared/types'
import { playerRatingInput, ratingPromptVisible, ratedTitles, saveRating, stepRatingAutoplay } from './ratings'

const movie = { metaId: 'tt001', type: 'movie', title: 'Film', videoId: 'tt001' } as const
const series = { ...movie, type: 'series', videoId: 'tt001:2:3', episode: { season: 2, episode: 3 } } as const

it('writes title, episode and removal payloads using the typed IPC contract', async () => {
  const set = vi.fn<LeApi['librarySetRating']>().mockResolvedValue(null)
  await saveRating(set, playerRatingInput(movie, 4))
  await saveRating(set, playerRatingInput(series, null))
  expect(set.mock.calls).toEqual([
    [{ metaId: 'tt001', stars: 4, meta: { id: 'tt001', type: 'movie', name: 'Film' } }],
    [{ metaId: 'tt001', videoId: 'tt001:2:3', season: 2, episode: 3, stars: null }]
  ])
})

it('handles the base branch’s unimplemented rating write without reporting a save', async () => {
  const set = vi.fn<LeApi['librarySetRating']>().mockRejectedValue(new Error('Non ancora implementato'))
  expect(await saveRating(set, playerRatingInput(movie, 4))).toEqual({ ok: false })
})

it('orders title ratings by stars, then by most recently rated, excluding episodes', () => {
  const rating = (metaId: string, stars: Rating['stars'], ratedAt: number, kind: Rating['kind'] = 'title'): Rating =>
    ({ id: metaId, metaId, kind, stars, ratedAt })
  const input = [rating('A', 2, 400), rating('B', 5, 100), rating('C', 5, 200), rating('D', 5, 500, 'episode')]
  expect(ratedTitles(input).map((r) => r.metaId)).toEqual(['C', 'B', 'A'])
  expect(input[0].metaId).toBe('A')
})

describe('end-of-playback ratings', () => {
  it('prompts during the next-episode card and on EOF even without a successor', () => {
    expect(ratingPromptVisible('playing', true, false)).toBe(true)
    expect(ratingPromptVisible('playing', false, false)).toBe(false)
    expect(ratingPromptVisible('ended', false, false)).toBe(true)
    expect(ratingPromptVisible('ended', true, true)).toBe(false)
  })

  it('preserves normal autoplay, waits during rating interaction even at EOF, and resumes afterwards', () => {
    const input = { countdownSec: 1, hasNext: true, resolving: false, hasError: false, paused: true, status: 'ended' }
    expect(stepRatingAutoplay(input, false)).toBe('tick')
    expect(stepRatingAutoplay({ ...input, countdownSec: 0 }, true)).toBe('wait')
    expect(stepRatingAutoplay({ ...input, countdownSec: 0 }, false)).toBe('play')
  })
})
