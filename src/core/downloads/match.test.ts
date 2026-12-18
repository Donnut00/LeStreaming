import { expect, it } from 'vitest'
import type { StreamCandidate } from '@shared/types'
import { pickMostSimilarStream } from './match'

const stream = (patch: Partial<StreamCandidate> = {}): StreamCandidate => ({ addonName: 'A', url: 'https://example.test', title: '', resolution: '1080p', hdr: null, remux: false, languages: ['ita'], cached: false, ...patch })

it('prefers cached candidates, then scores similarity with stable ties', () => {
  const reference = stream({ publisher: 'Group' })
  const uncached = stream({ publisher: 'Group' })
  const other = stream({ cached: true, publisher: 'Other' })
  const similar = stream({ cached: true, publisher: ' group ' })
  expect(pickMostSimilarStream([], reference)).toBeNull()
  expect(pickMostSimilarStream([uncached, other, similar, { ...similar }], reference)).toBe(similar)
})

it('ignores candidates without a url', () => {
  const reference = stream()
  expect(pickMostSimilarStream([stream({ url: '  ' }), stream({ url: '' })], reference)).toBeNull()
  const ok = stream({ url: 'https://ok.test' })
  expect(pickMostSimilarStream([stream({ url: '', cached: true }), ok], reference)).toBe(ok)
})
