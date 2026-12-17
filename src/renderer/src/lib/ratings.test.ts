import { afterEach, describe, expect, it, vi } from 'vitest'
import type { LeApi } from '@shared/ipc'
import type { Rating } from '@shared/types'
import { clampScore, formatScore, isRatingActive, playerRatingInput, ratingPromptVisible, ratedTitles, saveRating, scoreForKey, stepRatingAutoplay, stepScore, HOLD_ACCEL_AFTER_TICKS, HOLD_FAST_INTERVAL_MS, HOLD_INITIAL_DELAY_MS, HOLD_SLOW_INTERVAL_MS, startHoldRepeat } from './ratings'

describe('hold repeat', () => {
  afterEach(() => vi.useRealTimers())

  it('steps immediately, waits, then accelerates after the slow ticks', () => {
    vi.useFakeTimers()
    const tick = vi.fn()
    const stop = startHoldRepeat(tick)
    expect(tick).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(HOLD_INITIAL_DELAY_MS - 1)
    expect(tick).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(1)
    expect(tick).toHaveBeenCalledTimes(2)
    for (let i = 1; i < HOLD_ACCEL_AFTER_TICKS; i++) {
      vi.advanceTimersByTime(HOLD_SLOW_INTERVAL_MS - 1)
      expect(tick).toHaveBeenCalledTimes(i + 1)
      vi.advanceTimersByTime(1)
      expect(tick).toHaveBeenCalledTimes(i + 2)
    }
    vi.advanceTimersByTime(HOLD_FAST_INTERVAL_MS - 1)
    expect(tick).toHaveBeenCalledTimes(HOLD_ACCEL_AFTER_TICKS + 1)
    vi.advanceTimersByTime(1)
    expect(tick).toHaveBeenCalledTimes(HOLD_ACCEL_AFTER_TICKS + 2)
    stop()
  })

  it('stops without scheduling when the immediate tick returns false', () => {
    vi.useFakeTimers()
    const tick = vi.fn(() => false)
    startHoldRepeat(tick)()
    expect(vi.getTimerCount()).toBe(0)
    vi.runAllTimers()
    expect(tick).toHaveBeenCalledTimes(1)
  })

  it('stops automatically when a repeated tick returns false', () => {
    vi.useFakeTimers()
    const tick = vi.fn().mockReturnValueOnce(true).mockReturnValueOnce(false)
    startHoldRepeat(tick)
    vi.advanceTimersByTime(HOLD_INITIAL_DELAY_MS)
    expect(vi.getTimerCount()).toBe(0)
    vi.advanceTimersByTime(10000)
    expect(tick).toHaveBeenCalledTimes(2)
  })

  it('stops when stop() is called from inside onTick, also in the fast stage', () => {
    vi.useFakeTimers()
    let stop = (): void => {}
    let calls = 0
    const tick = vi.fn(() => { if (++calls === HOLD_ACCEL_AFTER_TICKS + 3) stop() })
    stop = startHoldRepeat(tick)
    vi.advanceTimersByTime(HOLD_INITIAL_DELAY_MS + HOLD_SLOW_INTERVAL_MS * HOLD_ACCEL_AFTER_TICKS + HOLD_FAST_INTERVAL_MS * 10)
    expect(tick).toHaveBeenCalledTimes(HOLD_ACCEL_AFTER_TICKS + 3)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('stops immediately and idempotently', () => {
    vi.useFakeTimers()
    const tick = vi.fn()
    const stop = startHoldRepeat(tick)
    stop()
    stop()
    expect(vi.getTimerCount()).toBe(0)
    vi.advanceTimersByTime(10000)
    expect(tick).toHaveBeenCalledTimes(1)
  })
})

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

it('formats a score with two Italian decimal digits', () => {
  expect(formatScore(8.25)).toBe('8,25')
  expect(formatScore(8.7)).toBe('8,70')
  expect(formatScore(10)).toBe('10,00')
})

it('clamps, rounds and steps scores without floating-point drift', () => {
  expect(clampScore(-1)).toBe(1)
  expect(clampScore(11)).toBe(10)
  expect(clampScore(8.654)).toBe(8.65)
  expect(clampScore(8.655)).toBe(8.66)
  expect(clampScore(1.005)).toBe(1.01)
  expect(clampScore(8.675)).toBe(8.68)
  expect(clampScore(1.015)).toBe(1.02)
  expect(scoreForKey(9.95, 'PageUp')).toBe(10)
  expect(scoreForKey(1.05, 'PageDown')).toBe(1)
  expect(stepScore(8.24, 1)).toBe(8.25)
  expect(stepScore(8.25, -1)).toBe(8.24)
  expect(stepScore(10, 1)).toBe(10)
  expect(stepScore(1, -1)).toBe(1)
})

it.each([
  ['ArrowRight', 8.26], ['ArrowUp', 8.26], ['ArrowLeft', 8.24], ['ArrowDown', 8.24],
  ['PageUp', 8.35], ['PageDown', 8.15], ['Home', 1], ['End', 10], ['Tab', undefined]
] as const)('maps %s to the expected slider value', (key, expected) => {
  expect(scoreForKey(8.25, key)).toBe(expected)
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
