import { join, resolve } from 'node:path'
import { app } from 'electron'

export interface PathResolutionOptions {
  isPackaged?: boolean
  resourcesPath?: string
  projectRoot?: string
}

export function getMpvDir(options: PathResolutionOptions = {}): string {
  const isPackaged = options.isPackaged ?? app.isPackaged
  if (isPackaged) {
    const resourcesPath = options.resourcesPath ?? process.resourcesPath
    return join(resourcesPath, 'mpv')
  }
  const projectRoot = options.projectRoot ?? resolve(__dirname, '../..')
  return join(projectRoot, 'resources', 'mpv')
}

export function getMpvPath(options: PathResolutionOptions = {}): string {
  return join(getMpvDir(options), process.platform === 'win32' ? 'mpv.exe' : 'mpv')
}
