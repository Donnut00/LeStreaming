import path from 'node:path'
import { deleteAllowedDownloadFile, listDownloadedVideos, resolveAllowedDownloadFile } from '@core/downloads/localFiles'
import { titleFromFilename } from '@core/downloads/filename'
import type { PlayRequest } from '@shared/types'
import { mkdir } from 'node:fs/promises'
import { shell } from 'electron'
import { createDownloadManager, type DownloadManagerDeps } from '@core/downloads/manager'
import type { SettingsStore } from '@core/store/settings'
import type { LeEvents } from '@shared/ipc'

export function createDownloadHandlers(deps: {
  openLocalPlayer: (request: PlayRequest) => Promise<void>
  settings: SettingsStore
  findStreams: DownloadManagerDeps['findStreams']
  sendEvent: (event: 'downloads:state', state: LeEvents['downloads:state']) => void
  redact: (text: string) => string
  defaultDir: string
}) {
  const directory = (): string => {
    const configured = deps.settings.get().downloadDir.trim()
    return path.isAbsolute(configured) ? configured : deps.defaultDir
  }
  const manager = createDownloadManager({ defaultDir: deps.defaultDir, getDownloadDir: directory, findStreams: deps.findStreams, redact: deps.redact, onStateChange: (state) => deps.sendEvent('downloads:state', state) })
  return {
    handlers: {
      downloadsListFiles: () => listDownloadedVideos(directory()),
      downloadsPlayFile: async (filePath: string) => {
        const resolvedPath = await resolveAllowedDownloadFile(filePath, directory(), manager.isManagedCompletedFile)
        const filename = path.basename(resolvedPath)
        const title = titleFromFilename(filename)
        await deps.openLocalPlayer({
          localFile: true, metaId: 'local:' + filename, type: 'movie', videoId: resolvedPath, title,
          stream: { url: resolvedPath, filename, title, addonId: 'local-download', addonName: 'Download locale', resolution: '?', hdr: null, remux: false, languages: [], cached: true }
        })
      },
      downloadsDeleteFile: async (filePath: string) => {
        const deleted = await deleteAllowedDownloadFile(filePath, directory(), manager.isManagedCompletedFile, (p) => shell.trashItem(p))
        manager.removeCompletedByPath(deleted)
        manager.removeCompletedByPath(filePath)
      },
      downloadsGetState: async () => manager.getState(),
      downloadsEnqueue: async (request: Parameters<typeof manager.enqueue>[0]) => manager.enqueue(request),
      downloadsEnqueueBulk: async (request: Parameters<typeof manager.enqueueBulk>[0]) => manager.enqueueBulk(request),
      downloadsCancel: async (id: string) => manager.cancel(id),
      downloadsClearFinished: async () => manager.clearFinished(),
      downloadsOpenFolder: async (filePath?: string) => {
        if (filePath) {
          try {
            shell.showItemInFolder(await resolveAllowedDownloadFile(filePath, directory(), manager.isManagedCompletedFile))
            return
          } catch { /* file deleted or moved: fall back to the folder */ }
        }
        const dir = directory()
        await mkdir(dir, { recursive: true })
        const error = await shell.openPath(dir)
        if (error) throw new Error(error)
      }
    },
    dispose: manager.dispose
  }
}
