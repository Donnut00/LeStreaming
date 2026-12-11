import { create } from 'zustand'
import {
  SEARCH_HISTORY_STORAGE_KEY,
  addSearch,
  parseSearchHistory,
  removeSearch
} from '../lib/searchHistory'

function readStoredHistory(): string[] {
  try {
    if (typeof localStorage === 'undefined') return []
    return parseSearchHistory(localStorage.getItem(SEARCH_HISTORY_STORAGE_KEY))
  } catch {
    return []
  }
}

function writeStoredHistory(items: string[]): void {
  try {
    if (typeof localStorage === 'undefined') return
    if (items.length === 0) {
      localStorage.removeItem(SEARCH_HISTORY_STORAGE_KEY)
    } else {
      localStorage.setItem(SEARCH_HISTORY_STORAGE_KEY, JSON.stringify(items))
    }
  } catch {
    // Ignore storage quota or privacy mode errors.
  }
}

interface SearchHistoryStore {
  items: string[]
  add: (query: string) => void
  remove: (query: string) => void
  clear: () => void
}

export const useSearchHistory = create<SearchHistoryStore>((set) => ({
  items: readStoredHistory(),
  add: (query) =>
    set((s) => {
      const next = addSearch(s.items, query)
      writeStoredHistory(next)
      return { items: next }
    }),
  remove: (query) =>
    set((s) => {
      const next = removeSearch(s.items, query)
      writeStoredHistory(next)
      return { items: next }
    }),
  clear: () =>
    set(() => {
      writeStoredHistory([])
      return { items: [] }
    })
}))
