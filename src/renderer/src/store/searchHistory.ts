import { create } from 'zustand'
import { addSearch, removeSearch } from '../lib/searchHistory'
import { useSettings } from './settingsStore'

interface SearchHistoryStore {
  items: string[]
  add: (query: string) => void
  remove: (query: string) => void
  clear: () => void
}

export const useSearchHistory = create<SearchHistoryStore>(() => ({
  items: useSettings.getState().settings.searchHistory ?? [],
  add: (query) => { void useSettings.getState().update({ searchHistory: addSearch(useSettings.getState().settings.searchHistory ?? [], query) }).catch(() => {}) },
  remove: (query) => { void useSettings.getState().update({ searchHistory: removeSearch(useSettings.getState().settings.searchHistory ?? [], query) }).catch(() => {}) },
  clear: () => { void useSettings.getState().update({ searchHistory: [] }).catch(() => {}) }
}))
useSettings.subscribe((state) => useSearchHistory.setState({ items: state.settings.searchHistory ?? [] }))
