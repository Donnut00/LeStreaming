import { beforeEach, describe, expect, it } from 'vitest'
import { SEARCH_HISTORY_STORAGE_KEY } from '../lib/searchHistory'
import { useSearchHistory } from './searchHistory'

function createMemoryStorage(): Storage {
  const map = new Map<string, string>()
  return {
    get length() {
      return map.size
    },
    clear: () => map.clear(),
    getItem: (k) => map.get(k) ?? null,
    key: (i) => Array.from(map.keys())[i] ?? null,
    removeItem: (k) => {
      map.delete(k)
    },
    setItem: (k, v) => {
      map.set(k, v)
    }
  }
}

describe('searchHistory store', () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: createMemoryStorage(),
      configurable: true,
      writable: true
    })
    useSearchHistory.setState({ items: [] })
  })

  it('adds, removes, and clears items while persisting to localStorage', () => {
    const s = useSearchHistory.getState()
    s.add('dragon')
    s.add('robert de niro')
    expect(useSearchHistory.getState().items).toEqual(['robert de niro', 'dragon'])
    expect(JSON.parse(localStorage.getItem(SEARCH_HISTORY_STORAGE_KEY) ?? '[]')).toEqual([
      'robert de niro',
      'dragon'
    ])

    s.remove('dragon')
    expect(useSearchHistory.getState().items).toEqual(['robert de niro'])
    expect(JSON.parse(localStorage.getItem(SEARCH_HISTORY_STORAGE_KEY) ?? '[]')).toEqual(['robert de niro'])

    s.clear()
    expect(useSearchHistory.getState().items).toEqual([])
    expect(localStorage.getItem(SEARCH_HISTORY_STORAGE_KEY)).toBeNull()
  })
})
