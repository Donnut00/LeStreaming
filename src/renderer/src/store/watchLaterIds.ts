import { create } from 'zustand'
import { api } from '../lib/api'

/**
 * Lightweight mirror of the "Guarda dopo" ids so card context menus can show
 * "Aggiungi" / "Rimuovi" synchronously (needed for the keyboard handler).
 * Refreshed on demand and whenever the main process emits 'library:changed'.
 */
interface WatchLaterIdsStore {
  ids: string[]
  loaded: boolean
  refresh: () => Promise<string[]>
}

let subscribed = false

export const useWatchLaterIds = create<WatchLaterIdsStore>((set) => ({
  ids: [],
  loaded: false,
  refresh: async () => {
    const list = await api().libraryGetWatchLater()
    const ids = list.map((m) => m.id)
    set({ ids, loaded: true })
    return ids
  }
}))

/** Subscribes once to library changes and loads the list. Safe to call from every card. */
export function ensureWatchLaterIds(): void {
  if (subscribed) return
  subscribed = true
  const refresh = (): void => {
    useWatchLaterIds
      .getState()
      .refresh()
      .catch(() => undefined)
  }
  window.api.on('library:changed', refresh)
  refresh()
}
