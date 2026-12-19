import { create } from 'zustand'
import type { DownloadedFile, DownloadItem, DownloadQueueState } from '@shared/types'
import { it } from '@shared/i18n/it'
import { api, errorMessage } from '../lib/api'
import { toast } from './toastStore'

interface DownloadsStore {
  defaultDir: string
  items: DownloadItem[]
  loaded: boolean
  files: DownloadedFile[]
  loadingFiles: boolean
  filesError: string | null
  refreshFiles: () => Promise<void>
  playFile: (filePath: string) => Promise<void>
  deleteFile: (filePath: string) => Promise<boolean>
  init: () => () => void
  cancel: (id: string) => Promise<void>
  clearFinished: () => Promise<void>
  openFolder: (filePath?: string) => Promise<void>
}

let subscribers = 0
let unsubscribe: (() => void) | undefined
let generation = 0
let refreshSeq = 0

export const useDownloadsStore = create<DownloadsStore>((set, get) => ({
  defaultDir: '', items: [], loaded: false, files: [], loadingFiles: false, filesError: null,
  refreshFiles: async () => {
    const seq = ++refreshSeq
    set({ loadingFiles: true })
    try {
      const files = await api().downloadsListFiles()
      if (seq === refreshSeq) set({ files, filesError: null, loadingFiles: false })
    } catch (err) {
      if (seq === refreshSeq) set({ filesError: errorMessage(err), loadingFiles: false })
    }
  },
  playFile: async (filePath) => {
    try { await api().downloadsPlayFile(filePath) } catch (err) { toast.error(errorMessage(err) || it.downloads.playError) }
  },
  deleteFile: async (filePath) => {
    try {
      await api().downloadsDeleteFile(filePath)
    } catch (err) {
      toast.error(errorMessage(err) || it.downloads.deleteError)
      return false
    }
    await get().refreshFiles().catch(() => {})
    toast.success(it.downloads.deleteSuccess)
    return true
  },
  init: () => {
    subscribers++
    if (subscribers === 1) {
      const current = ++generation
      void get().refreshFiles()
      let received = false
      const update = (state: DownloadQueueState): void => {
        const previous = new Map(get().items.map((item) => [item.id, item.status]))
        if (state.items.some((item) => item.status === 'completed' && previous.get(item.id) !== 'completed')) void get().refreshFiles()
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
