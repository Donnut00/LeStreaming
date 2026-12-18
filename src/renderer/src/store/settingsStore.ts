import { create } from 'zustand'
import { DEFAULT_SETTINGS, type DeepPartial, type Settings, type TextSize } from '@shared/types'
import { api } from '../lib/api'
import { deepMerge } from '../lib/deepMerge'
import { parseSearchHistory, SEARCH_HISTORY_STORAGE_KEY } from '../lib/searchHistory'
import { useDownloadsStore } from './downloadsStore'

export async function migrateSearchHistory(current: string[], storage: Pick<Storage, 'getItem' | 'removeItem'>, update: (patch: DeepPartial<Settings>) => Promise<unknown>): Promise<void> {
  const legacy = parseSearchHistory(storage.getItem(SEARCH_HISTORY_STORAGE_KEY))
  if (current.length || !legacy.length) return
  await update({ searchHistory: legacy })
  storage.removeItem(SEARCH_HISTORY_STORAGE_KEY)
}

const TEXT_SCALE: Record<TextSize, string> = { normal: '18px', large: '21px', xlarge: '24px' }

export function applyTextSize(size: TextSize): void {
  document.documentElement.style.fontSize = TEXT_SCALE[size] ?? TEXT_SCALE.normal
}

interface SettingsStore {
  settings: Settings
  loaded: boolean
  load: () => Promise<void>
  update: (patch: DeepPartial<Settings>, options?: { optimistic?: boolean }) => Promise<void>
}

export const useSettings = create<SettingsStore>((set, get) => ({
  settings: DEFAULT_SETTINGS,
  loaded: false,
  load: async () => {
    try {
      const s = await api().settingsGet()
      applyTextSize(s.ui.textSize)
      set({ settings: s, loaded: true })
      try {
        if (typeof localStorage !== 'undefined') await migrateSearchHistory(s.searchHistory ?? [], localStorage, get().update)
      } catch { /* retain local history for a later retry */ }
    } catch {
      set({ loaded: true })
    }
  },
  update: async (patch, options) => {
    const optimisticMode = options?.optimistic !== false
    const previous = get().settings
    if (optimisticMode) {
      const optimistic = deepMerge(previous, patch)
      applyTextSize(optimistic.ui.textSize)
      set({ settings: optimistic })
    }
    try {
      const saved = await api().settingsUpdate(patch)
      applyTextSize(saved.ui.textSize)
      set({ settings: saved })
      if ('downloadDir' in patch) void useDownloadsStore.getState().refreshFiles()
    } catch (e) {
      if (optimisticMode) {
        applyTextSize(previous.ui.textSize)
        set({ settings: previous })
      }
      throw e
    }
  }
}))
