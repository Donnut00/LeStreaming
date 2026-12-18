import path from 'node:path'
import { readdir, realpath, stat } from 'node:fs/promises'
import type { DownloadedFile } from '@shared/types'
import { isVideoFilename, titleFromFilename } from './filename'

export function isPathInsideDir(parentDir: string, candidatePath: string): boolean {
  let parent = path.resolve(parentDir)
  let candidate = path.resolve(candidatePath)
  if (process.platform === 'win32') { parent = parent.toLowerCase(); candidate = candidate.toLowerCase() }
  const rel = path.relative(parent, candidate)
  return rel !== '' && rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel)
}

export async function listDownloadedVideos(dir: string): Promise<DownloadedFile[]> {
  let realDir: string
  try { realDir = await realpath(dir) } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
  let entries
  try { entries = await readdir(realDir, { withFileTypes: true }) } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
  const files = await Promise.all(entries.filter((entry) => isVideoFilename(entry.name)).map(async (entry) => {
    const file = path.join(realDir, entry.name)
    try {
      const [st, realFile] = await Promise.all([stat(file), realpath(file)])
      if (!st.isFile() || !isPathInsideDir(realDir, realFile)) return null
      return { filePath: path.resolve(dir, entry.name), filename: entry.name, title: titleFromFilename(entry.name), sizeBytes: st.size, modifiedAt: st.mtimeMs }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw error
    }
  }))
  return files.filter((file): file is DownloadedFile => file !== null)
    .sort((a, b) => b.modifiedAt - a.modifiedAt || a.filename.localeCompare(b.filename))
}

export async function resolveAllowedDownloadFile(filePath: string, allowedDir: string, isManagedCompleted?: (p: string) => boolean): Promise<string> {
  const denied = (): Error => new Error('File video non trovato o non consentito')
  if (typeof filePath !== 'string' || !filePath || filePath.includes('\0') || !isVideoFilename(filePath)) throw denied()
  try {
    const [st, realFile] = await Promise.all([stat(filePath), realpath(filePath)])
    if (!st.isFile() || !isVideoFilename(realFile)) throw denied()
    if (isManagedCompleted?.(filePath) || isManagedCompleted?.(realFile)) return realFile
    const realDir = await realpath(allowedDir)
    if (isPathInsideDir(realDir, realFile)) return realFile
  } catch { /* Do not expose filesystem details to the renderer. */ }
  throw denied()
}
