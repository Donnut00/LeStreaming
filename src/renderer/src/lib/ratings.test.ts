import { describe, expect, it, vi } from 'vitest'
import type { LeApi } from '@shared/ipc'
import type { Rating } from '@shared/types'
import { clampScore, formatScore, isRatingActive, playerRatingInput, ratingPromptVisible, ratedTitles, saveRating, scoreForKey, stepRatingAutoplay, stepScore } from './ratings'

const movie = { metaId: 'tt001', type: 'movie', title: 'Film', videoId: 'tt001' } as const
const series = { ...movie, type: 'series', videoId: 'tt001:2:3', episode: { season: 2, episode: 3 } } as const

it('writes title, episode and removal payloads using the typed IPC contract', async () => {
  const set = vi.fn<LeApi['librarySetRating']>().mockResolvedValue(null)
  await saveRating(set, playerRatingInput(movie, 8.7))
  await saveRating(set, playerRatingInput(series, null))
  expect(set.mock.calls).toEqual([
    [{ metaId: 'tt001', score: 8.7, meta: { id: 'tt001', type: 'movie', name: 'Film' } }],
    [{ metaId: 'tt001', videoId: 'tt001:2:3', season: 2, episode: 3, score: null }]
  ])
})

it('handles the base branch’s unimplemented rating write without reporting a save', async () => {
  const set = vi.fn<LeApi['librarySetRating']>().mockRejectedValue(new Error('Non ancora implementato'))
  expect(await saveRating(set, playerRatingInput(movie, 8.7))).toEqual({ ok: false })
})

it('orders title ratings by score, then by most recently rated, excluding episodes', () => {
  const rating = (metaId: string, score: Rating['score'], ratedAt: number, kind: Rating['kind'] = 'title'): Rating =>
    ({ id: metaId, metaId, kind, score, ratedAt })
  const input = [rating('A', 8.6, 400), rating('B', 8.7, 100), rating('C', 8.7, 200), rating('D', 10, 500, 'episode')]
  expect(ratedTitles(input).map((r) => r.metaId)).toEqual(['C', 'B', 'A'])
  expect(input[0].metaId).toBe('A')
})

it('formats a score with one Italian decimal digit', () => {
  expect(formatScore(8.7)).toBe('8,7')
  expect(formatScore(10)).toBe('10,0')
})

it('clamps, rounds and steps scores without floating-point drift', () => {
  expect(clampScore(-1)).toBe(1)
  expect(clampScore(11)).toBe(10)
  expect(clampScore(8.65)).toBe(8.7)
  expect(stepScore(8.6, 1)).toBe(8.7)
  expect(stepScore(10, 1)).toBe(10)
  expect(stepScore(1, -1)).toBe(1)
})

it.each([
  ['ArrowRight', 8.8], ['ArrowUp', 8.8], ['ArrowLeft', 8.6], ['ArrowDown', 8.6],
  ['PageUp', 9.7], ['PageDown', 7.7], ['Home', 1], ['End', 10], ['Tab', undefined]
] as const)('maps %s to the expected slider value', (key, expected) => {
  expect(scoreForKey(8.7, key)).toBe(expected)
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

  it('resumes autoplay after saving score or ending pointer interaction without keyboard focus', () => {
    const input = { countdownSec: 3, hasNext: true, resolving: false, hasError: false, paused: false, status: 'playing' }
    // Pointer interaction pauses while pressed, resumes on release if not keyboard-focused.
    expect(stepRatingAutoplay(input, isRatingActive({ pointer: true, focus: false, saving: false }))).toBe('wait')
    expect(stepRatingAutoplay(input, isRatingActive({ pointer: false, focus: false, saving: false }))).toBe('tick')
    // Saving pauses while in flight, resumes once save completes and clears pointer/focus.
    expect(stepRatingAutoplay(input, isRatingActive({ pointer: false, focus: true, saving: true }))).toBe('wait')
    expect(stepRatingAutoplay(input, isRatingActive({ pointer: false, focus: false, saving: false }))).toBe('tick')
    // Keyboard focus (:focus-visible) keeps autoplay paused until blur or save.
    expect(stepRatingAutoplay(input, isRatingActive({ pointer: false, focus: true, saving: false }))).toBe('wait')
    // Unsaved (dirty) rating draft keeps autoplay paused even after pointer release without focus-visible.
    expect(stepRatingAutoplay(input, isRatingActive({ pointer: false, focus: false, saving: false, dirty: true }))).toBe('wait')
    expect(stepRatingAutoplay(input, isRatingActive({ pointer: false, focus: false, saving: false, dirty: false }))).toBe('tick')
  })
})
