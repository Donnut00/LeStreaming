import { create } from 'zustand'
import type { DownloadItem, DownloadQueueState } from '@shared/types'
import { it } from '@shared/i18n/it'
import { api } from '../lib/api'
import { toast } from './toastStore'

interface DownloadsStore {
  defaultDir: string
  items: DownloadItem[]
  loaded: boolean
  init: () => () => void
  cancel: (id: string) => Promise<void>
  clearFinished: () => Promise<void>
  openFolder: (filePath?: string) => Promise<void>
}

let subscribers = 0
let unsubscribe: (() => void) | undefined
let generation = 0

export const useDownloadsStore = create<DownloadsStore>((set, get) => ({
  defaultDir: '', items: [], loaded: false,
  init: () => {
    subscribers++
    if (subscribers === 1) {
      const current = ++generation
      let received = false
      const update = (state: DownloadQueueState): void => {
        const previous = new Map(get().items.map((item) => [item.id, item.status]))
        if (get().loaded) for (const item of state.items) {
          const old = previous.get(item.id)
          if (old && old !== item.status && item.status === 'completed') toast.success(it.downloads.completedToast)
          if (old && old !== item.status && item.status === 'error') toast.error(it.downloads.errorToast)
        }
        set({ ...state, loaded: true })
      }
      unsubscribe = api().on('downloads:state', (state) => { received = true; update(state) })
      void api().downloadsGetState().then((state) => { if (current === generation && !received) update(state) }).catch(() => { if (current === generation) set({ loaded: true }) })
    }
    let closed = false
    return () => {
      if (closed) return
      closed = true
      if (--subscribers === 0) { generation++; unsubscribe?.(); unsubscribe = undefined }
    }
  },
  cancel: (id) => api().downloadsCancel(id),
  clearFinished: () => api().downloadsClearFinished(),
  openFolder: (filePath) => api().downloadsOpenFolder(filePath)
}))
