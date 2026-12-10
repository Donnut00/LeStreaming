import { describe, expect, it } from 'vitest'
import { sourceFilters } from './sourceFilters'

const torrentio = { addonName: 'Torrentio', url: 'https://test.invalid/1' }
const aio = { addonName: 'AIOStreams', url: 'https://test.invalid/2' }
const torrentio2 = { addonName: 'Torrentio', url: 'https://test.invalid/3' }

const ranked = [torrentio, aio, torrentio2]

describe('sourceFilters', () => {
  it('counts exact addon names in first-seen order and returns all ranked sources by default', () => {
    const result = sourceFilters(ranked, null)
    expect(result.addons).toEqual([
      { name: 'Torrentio', count: 2 },
      { name: 'AIOStreams', count: 1 }
    ])
    expect(result.visible).toEqual(ranked)
  })

  it('filters without re-ranking or changing the other chip counts', () => {
    const result = sourceFilters(ranked, 'Torrentio')
    expect(result.visible).toEqual([torrentio, torrentio2])
    expect(result.active).toBe('Torrentio')
    expect(result.addons).toEqual(sourceFilters(ranked, null).addons)
  })

  it('falls back to all when a partial addon disappears from the final results', () => {
    const result = sourceFilters([torrentio], 'AIOStreams')
    expect(result.active).toBeNull()
    expect(result.visible).toEqual([torrentio])
  })

  it('preserves empty and reserved-looking names instead of confusing them with the all filter', () => {
    const unnamed = { addonName: '' }
    const namedAll = { addonName: 'Tutte' }
    expect(sourceFilters([unnamed, namedAll], '').visible).toEqual([unnamed])
    expect(sourceFilters([unnamed, namedAll], 'Tutte').visible).toEqual([namedAll])
    expect(sourceFilters([], 'Tutte')).toEqual({ addons: [], visible: [], active: null })
  })
})
