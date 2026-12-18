import { existsSync } from 'node:fs'
import path from 'node:path'
import { mkdir } from 'node:fs/promises'
import { shell } from 'electron'
import { createDownloadManager, type DownloadManagerDeps } from '@core/downloads/manager'
import type { SettingsStore } from '@core/store/settings'
import type { LeEvents } from '@shared/ipc'

export function createDownloadHandlers(deps: {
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
      downloadsGetState: async () => manager.getState(),
      downloadsEnqueue: async (request: Parameters<typeof manager.enqueue>[0]) => manager.enqueue(request),
      downloadsEnqueueBulk: async (request: Parameters<typeof manager.enqueueBulk>[0]) => manager.enqueueBulk(request),
      downloadsCancel: async (id: string) => manager.cancel(id),
      downloadsClearFinished: async () => manager.clearFinished(),
      downloadsOpenFolder: async (filePath?: string) => {
        if (filePath && manager.isManagedCompletedFile(filePath) && existsSync(filePath)) shell.showItemInFolder(filePath)
        else {
          const dir = directory()
          await mkdir(dir, { recursive: true })
          const error = await shell.openPath(dir)
          if (error) throw new Error(error)
        }
      }
    },
    dispose: manager.dispose
  }
}
