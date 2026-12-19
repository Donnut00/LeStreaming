import path from 'node:path'
import { lstat, readdir, realpath, stat, unlink } from 'node:fs/promises'
import type { DownloadedFile } from '@shared/types'
import { isVideoFilename, titleFromFilename } from './filename'

const MAX_SCAN_DEPTH = 5
const MAX_SCAN_ENTRIES = 5000
const SKIP_DIRS = new Set(['node_modules', '$recycle.bin', 'system volume information'])
const isSkippedDir = (name: string): boolean => name.startsWith('.') || SKIP_DIRS.has(name.toLowerCase())
const canFallback = (error: unknown): boolean => ['EINVAL', 'EPERM', 'UNKNOWN'].includes((error as NodeJS.ErrnoException).code ?? '')

export function stripWinExtendedPrefix(p: string): string {
  if (/^\\\\\?\\UNC\\/i.test(p)) return '\\\\' + p.slice(8)
  return p.startsWith('\\\\?\\') ? p.slice(4) : p
}

function normalizeComparePath(p: string): string {
  const resolved = path.resolve(stripWinExtendedPrefix(p))
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

export function isPathInsideDir(parentDir: string, candidatePath: string): boolean {
  const rel = path.relative(normalizeComparePath(parentDir), normalizeComparePath(candidatePath))
  return rel !== '' && rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel)
}

const hasSkippedSegment = (rootDir: string, targetDir: string): boolean =>
  path.relative(normalizeComparePath(rootDir), normalizeComparePath(targetDir)).split(path.sep).some(isSkippedDir)

export async function listDownloadedVideos(dir: string): Promise<DownloadedFile[]> {
  const rootDir = path.resolve(dir)
  let realRootDir: string
  try {
    realRootDir = await realpath(rootDir)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    if (!canFallback(error) || !(await stat(rootDir)).isDirectory()) throw error
    realRootDir = rootDir
  }
  const files: DownloadedFile[] = []
  const visitedDirs = new Set<string>()
  let scanned = 0
  const scan = async (currentDir: string, realDir: string, depth: number): Promise<void> => {
    const key = normalizeComparePath(realDir)
    if (visitedDirs.has(key)) return
    visitedDirs.add(key)
    let entries
    try { entries = await readdir(currentDir, { withFileTypes: true }) } catch (error) {
      if (depth === 0 && (error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      return
    }
    for (const entry of entries) {
      if (++scanned > MAX_SCAN_ENTRIES) return
      if (entry.isDirectory() && isSkippedDir(entry.name)) continue
      const entryPath = path.join(currentDir, entry.name)
      try {
        if (entry.isSymbolicLink()) {
          const [st, target] = await Promise.all([stat(entryPath), realpath(entryPath)])
          if (!isPathInsideDir(realRootDir, target)) continue
          if (st.isDirectory() && (isSkippedDir(entry.name) || hasSkippedSegment(realRootDir, target))) continue
          if (st.isDirectory() && depth < MAX_SCAN_DEPTH) await scan(entryPath, target, depth + 1)
          else if (st.isFile() && isVideoFilename(entry.name) && isVideoFilename(target)) {
            files.push({ filePath: path.resolve(entryPath), filename: entry.name, title: titleFromFilename(entry.name), sizeBytes: st.size, modifiedAt: st.mtimeMs })
          }
        } else if (entry.isDirectory() && depth < MAX_SCAN_DEPTH) {
          let target: string
          try { target = await realpath(entryPath) } catch (error) {
            if (!canFallback(error)) continue
            target = entryPath
          }
          if (isPathInsideDir(realRootDir, target) || (target === entryPath && isPathInsideDir(rootDir, target))) await scan(entryPath, target, depth + 1)
        } else if (entry.isFile() && isVideoFilename(entry.name) && !entry.name.toLowerCase().endsWith('.part')) {
          const st = await stat(entryPath)
          if (!st.isFile()) continue
          let contained: boolean
          try { contained = isPathInsideDir(realRootDir, await realpath(entryPath)) } catch (error) {
            contained = canFallback(error) && isPathInsideDir(rootDir, entryPath)
          }
          if (contained) files.push({ filePath: path.resolve(entryPath), filename: entry.name, title: titleFromFilename(entry.name), sizeBytes: st.size, modifiedAt: st.mtimeMs })
        }
      } catch { /* Skip inaccessible entries without hiding other downloads. */ }
    }
  }
  await scan(rootDir, realRootDir, 0)
  return files.sort((a, b) => b.modifiedAt - a.modifiedAt || a.filename.localeCompare(b.filename))
}

export async function resolveAllowedDownloadFile(filePath: string, allowedDir: string, isManagedCompleted?: (p: string) => boolean): Promise<string> {
  const denied = (): Error => new Error('File video non trovato o non consentito')
  if (typeof filePath !== 'string' || !filePath || filePath.includes('\0') || filePath.toLowerCase().endsWith('.part') || !isVideoFilename(filePath)) throw denied()
  try {
    const [lst, st] = await Promise.all([lstat(filePath), stat(filePath)])
    if (!st.isFile()) throw denied()
    let resolved: string
    try { resolved = await realpath(filePath) } catch (error) {
      if (lst.isSymbolicLink() || !canFallback(error)) throw error
      resolved = path.join(stripWinExtendedPrefix(await realpath(path.dirname(filePath))), path.basename(filePath))
    }
    resolved = stripWinExtendedPrefix(resolved)
    if (lst.isSymbolicLink() && !isVideoFilename(resolved)) throw denied()
    if (isManagedCompleted?.(filePath) || isManagedCompleted?.(resolved)) return resolved
    let realDir: string
    try { realDir = await realpath(allowedDir) } catch (error) {
      if (!canFallback(error) || !(await stat(allowedDir)).isDirectory()) throw error
      realDir = path.resolve(stripWinExtendedPrefix(allowedDir))
    }
    if (isPathInsideDir(realDir, resolved) || (!lst.isSymbolicLink() && isPathInsideDir(allowedDir, resolved))) return resolved
  } catch { /* Do not expose filesystem details to the renderer. */ }
  throw denied()
}

export async function deleteAllowedDownloadFile(filePath: string, allowedDir: string, isManagedCompleted?: (p: string) => boolean, trashFn?: (p: string) => Promise<void>): Promise<string> {
  const resolved = await resolveAllowedDownloadFile(filePath, allowedDir, isManagedCompleted)
  let isLink: boolean
  try { isLink = (await lstat(filePath)).isSymbolicLink() } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return resolved
    throw error
  }
  if (isLink) {
    let linkPath: string
    try {
      const realDir = stripWinExtendedPrefix(await realpath(allowedDir))
      linkPath = path.join(stripWinExtendedPrefix(await realpath(path.dirname(filePath))), path.basename(filePath))
      if (!isPathInsideDir(realDir, linkPath)) throw new Error()
    } catch { throw new Error('File video non trovato o non consentito') }
    try { await unlink(linkPath) } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      return resolved
    }
    return linkPath
  }
  try {
    if (trashFn) {
      try { await trashFn(resolved) } catch (error) {
        if (['EBUSY', 'EPERM', 'EACCES'].includes((error as NodeJS.ErrnoException | null)?.code ?? '')) throw error
        await unlink(resolved)
      }
    } else await unlink(resolved)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  return resolved
}
