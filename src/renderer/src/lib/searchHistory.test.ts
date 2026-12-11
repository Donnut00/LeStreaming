import { describe, expect, it } from 'vitest'
import {
  SEARCH_HISTORY_MAX,
  SEARCH_HISTORY_MIN_LENGTH,
  SEARCH_HISTORY_STORAGE_KEY,
  addSearch,
  parseSearchHistory,
  removeSearch
} from './searchHistory'

describe('searchHistory', () => {
  it('exports expected constants', () => {
    expect(SEARCH_HISTORY_MAX).toBe(5)
    expect(SEARCH_HISTORY_MIN_LENGTH).toBe(2)
    expect(SEARCH_HISTORY_STORAGE_KEY).toBe('lestreaming.searchHistory.v1')
  })

  it('trims and collapses internal spaces', () => {
    expect(addSearch([], '   robert   de   niro  ')).toEqual(['robert de niro'])
  })

  it('ignores queries shorter than 2 characters after trimming', () => {
    expect(addSearch(['dragon'], '')).toEqual(['dragon'])
    expect(addSearch(['dragon'], '   a   ')).toEqual(['dragon'])
    expect(addSearch(['dragon'], 'ab')).toEqual(['ab', 'dragon'])
  })

  it('dedupes case- and accent-insensitively with newest spelling winning at top', () => {
    const list = ['Città di Dio', 'Dragon', 'Amélie']
    expect(addSearch(list, 'citta   di dio')).toEqual(['citta di dio', 'Dragon', 'Amélie'])
    expect(addSearch(list, 'AMELIE')).toEqual(['AMELIE', 'Città di Dio', 'Dragon'])
  })

  it('caps history at 5 items, dropping the oldest', () => {
    let list: string[] = []
    for (const q of ['uno', 'due', 'tre', 'quattro', 'cinque', 'sei']) {
      list = addSearch(list, q)
    }
    expect(list).toEqual(['sei', 'cinque', 'quattro', 'tre', 'due'])
    expect(list).toHaveLength(5)
  })

  it('removes a matching entry case- and accent-insensitively', () => {
    const list = ['Amélie', 'Dragon']
    expect(removeSearch(list, 'amelie')).toEqual(['Dragon'])
    expect(removeSearch(list, 'missing')).toEqual(['Amélie', 'Dragon'])
  })

  it('parses stored JSON safely with fallback []', () => {
    expect(parseSearchHistory(null)).toEqual([])
    expect(parseSearchHistory('not-json')).toEqual([])
    expect(parseSearchHistory('{"a":1}')).toEqual([])
    expect(parseSearchHistory(JSON.stringify(['a', 123, '  dragon  ', 'DRAGON', 'matrix']))).toEqual([
      'dragon',
      'matrix'
    ])
  })
})
