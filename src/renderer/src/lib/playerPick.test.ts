import { describe, expect, it } from 'vitest'
import type { PlayerEndedEvent } from '@shared/ipc'
import { pickDetailPath } from './playerPick'

const baseEnded = (overrides: Partial<PlayerEndedEvent> = {}): PlayerEndedEvent => ({
  metaId: 'tt0903747',
  videoId: 'tt0903747:1:3',
  reason: 'error',
  positionSec: 120,
  durationSec: 2400,
  ...overrides
})

describe('playerPick helpers', () => {
  it('returns null when reason is not error', () => {
    expect(pickDetailPath(baseEnded({ reason: 'stop' }), '/')).toBeNull()
    expect(pickDetailPath(baseEnded({ reason: 'eof' }), '/')).toBeNull()
  })

  it('infers series when videoId differs from metaId', () => {
    expect(pickDetailPath(baseEnded(), '/')).toBe('/detail/series/tt0903747?pick=tt0903747%3A1%3A3')
  })

  it('infers movie when videoId equals metaId', () => {
    expect(pickDetailPath(baseEnded({ metaId: 'tt0816692', videoId: 'tt0816692' }), '/')).toBe(
      '/detail/movie/tt0816692?pick=tt0816692'
    )
  })

  it('preserves the current detail route media type when already on that title', () => {
    expect(
      pickDetailPath(baseEnded({ metaId: 'tt0816692', videoId: 'ep1' }), '/detail/movie/tt0816692')
    ).toBe('/detail/movie/tt0816692?pick=ep1')
  })
})
