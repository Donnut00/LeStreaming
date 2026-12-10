import { describe, expect, it } from 'vitest'
import { isInWatchLaterList, moveById, moveIndex, watchLaterIdsToRemove } from './watchLater'

const L = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
const ids = (l: Array<{ id: string }>): string => l.map((x) => x.id).join('')

describe('watchLater reorder', () => {
  it('moves up and down', () => {
    expect(ids(moveById(L, 'b', 'up'))).toBe('bac')
    expect(ids(moveById(L, 'b', 'down'))).toBe('acb')
  })
  it('is a no-op at the edges / unknown ids', () => {
    expect(ids(moveById(L, 'a', 'up'))).toBe('abc')
    expect(ids(moveById(L, 'c', 'down'))).toBe('abc')
    expect(ids(moveById(L, 'zz', 'down'))).toBe('abc')
  })
  it('moveIndex drag semantics', () => {
    expect(ids(moveIndex(L, 0, 2))).toBe('bca')
    expect(ids(moveIndex(L, 2, 0))).toBe('cab')
  })
  it('does not mutate', () => {
    moveById(L, 'a', 'down')
    expect(ids(L)).toBe('abc')
  })
})

describe('watchLater alias matching', () => {
  it('matches by either route alias or canonical id', () => {
    expect(isInWatchLaterList([{ id: 'tt0903747' }], 'tmdb:series:1396', 'tt0903747')).toBe(true)
    expect(isInWatchLaterList([{ id: 'tmdb:series:1396' }], 'tmdb:series:1396', 'tt0903747')).toBe(true)
    expect(isInWatchLaterList([{ id: 'tt9999999' }], 'tmdb:series:1396', 'tt0903747')).toBe(false)
  })
  it('returns all matching ids to remove (both alias and canonical)', () => {
    expect(
      watchLaterIdsToRemove([{ id: 'tmdb:series:1396' }, { id: 'tt0903747' }], 'tmdb:series:1396', 'tt0903747')
    ).toEqual(['tmdb:series:1396', 'tt0903747'])
    expect(watchLaterIdsToRemove([{ id: 'tmdb:series:1396' }], 'tmdb:series:1396', 'tt0903747')).toEqual([
      'tmdb:series:1396'
    ])
    expect(watchLaterIdsToRemove([], 'tmdb:series:1396', 'tt0903747')).toEqual(['tt0903747'])
  })
})
