import { describe, expect, it } from 'vitest'
import type { StreamsPartialEvent } from '@shared/ipc'
import { createStreamRequestId, matchesStreamPartial } from './streamSearch'

const baseEvent = (overrides: Partial<StreamsPartialEvent> = {}): StreamsPartialEvent => ({
  videoId: 'tt0903747:1:1',
  addonName: 'Torrentio',
  streams: [],
  done: false,
  ...overrides
})

describe('streamSearch helpers', () => {
  it('creates unique non-empty request ids', () => {
    const a = createStreamRequestId()
    const b = createStreamRequestId()
    expect(a.length).toBeGreaterThan(0)
    expect(b.length).toBeGreaterThan(0)
    expect(a).not.toBe(b)
  })

  it('rejects events for a different videoId', () => {
    expect(matchesStreamPartial(baseEvent({ videoId: 'other', requestId: 'req-1' }), 'tt0903747:1:1', 'req-1')).toBe(false)
  })

  it('accepts events with matching requestId and rejects events with another requestId', () => {
    expect(matchesStreamPartial(baseEvent({ requestId: 'req-2' }), 'tt0903747:1:1', 'req-2')).toBe(true)
    expect(matchesStreamPartial(baseEvent({ requestId: 'req-1' }), 'tt0903747:1:1', 'req-2')).toBe(false)
  })

  it('falls back to videoId match when requestId is absent', () => {
    expect(matchesStreamPartial(baseEvent({ requestId: undefined }), 'tt0903747:1:1', 'req-2')).toBe(true)
  })
})
