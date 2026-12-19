import { access, mkdtemp, mkdir, readFile, realpath, rm, symlink, utimes, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { deleteAllowedDownloadFile, isPathInsideDir, listDownloadedVideos, resolveAllowedDownloadFile, stripWinExtendedPrefix } from './localFiles'

let root = ''
afterEach(async () => { if (root) await rm(root, { recursive: true, force: true }) })

it('lists only contained videos, newest first, and handles a missing directory', async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'downloads-'))
  const dir = path.join(root, 'downloads')
  await mkdir(dir)
  const old = path.join(dir, 'Old.MKV')
  const fresh = path.join(dir, 'New.mp4')
  await Promise.all([old, fresh, path.join(dir, 'incomplete.mkv.part'), path.join(dir, 'note.txt'), path.join(root, 'outside.mkv')].map((p) => writeFile(p, 'video')))
  await mkdir(path.join(dir, 'folder.mkv'))
  for (const d of ['node_modules', '.hidden']) { await mkdir(path.join(dir, d)); await writeFile(path.join(dir, d, 'skip.mkv'), 'video') }
  await utimes(old, new Date(1000), new Date(1000))
  await utimes(fresh, new Date(2000), new Date(2000))
  try { await symlink(path.join(root, 'outside.mkv'), path.join(dir, 'link.mkv')) } catch (e) { if (!['EPERM', 'EACCES'].includes((e as NodeJS.ErrnoException).code ?? '')) throw e }
  expect(await listDownloadedVideos(path.join(root, 'missing'))).toEqual([])
  expect(await listDownloadedVideos(dir)).toEqual([
    expect.objectContaining({ filePath: fresh, filename: 'New.mp4', title: 'New', sizeBytes: 5 }),
    expect.objectContaining({ filePath: old, filename: 'Old.MKV', title: 'Old', sizeBytes: 5 })
  ])
})

it('scans nested videos and ignores broken or escaping links', async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'downloads-'))
  const dir = path.join(root, 'downloads')
  const sub = path.join(dir, 'sub')
  await mkdir(sub, { recursive: true })
  for (const name of ['ep1.mkv', 'clip.m2ts', 'clip.wmv', 'clip.mpg']) await writeFile(path.join(sub, name), 'x')
  const outside = path.join(root, 'outside.mkv')
  await writeFile(outside, 'x')
  try {
    await symlink(outside, path.join(sub, 'escape.mkv'))
    await symlink(path.join(root, 'missing.mkv'), path.join(sub, 'broken.mkv'))
  } catch (e) { if (!['EPERM', 'EACCES'].includes((e as NodeJS.ErrnoException).code ?? '')) throw e }
  expect((await listDownloadedVideos(dir)).map((file) => file.filename).sort()).toEqual(['clip.m2ts', 'clip.mpg', 'clip.wmv', 'ep1.mkv'])
  expect(await resolveAllowedDownloadFile(path.join(sub, 'ep1.mkv'), dir)).toBe(await realpath(path.join(sub, 'ep1.mkv')))
})

it('normalizes Windows extended prefixes', () => {
  expect(stripWinExtendedPrefix('\\\\?\\UNC\\server\\share')).toBe('\\\\server\\share')
  expect(stripWinExtendedPrefix('\\\\?\\C:\\folder')).toBe('C:\\folder')
  const parent = path.resolve('downloads')
  const child = path.join(parent, 'video.mkv')
  expect(isPathInsideDir('\\\\?\\' + parent, child)).toBe(true)
  expect(isPathInsideDir(parent, '\\\\?\\' + path.resolve('outside.mkv'))).toBe(false)
})

it('uses trash, falls back on generic errors, and preserves busy files', async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'downloads-'))
  const file = path.join(root, 'movie.mkv')
  await writeFile(file, 'video')
  const resolved = await realpath(file)
  const trash = vi.fn(async (_p: string) => {})
  expect(await deleteAllowedDownloadFile(file, root, undefined, trash)).toBe(resolved)
  expect(trash).toHaveBeenCalledWith(resolved)
  expect(await readFile(file, 'utf8')).toBe('video')
  const busy = Object.assign(new Error('busy'), { code: 'EBUSY' })
  await expect(deleteAllowedDownloadFile(file, root, undefined, async () => { throw busy })).rejects.toBe(busy)
  expect(await readFile(file, 'utf8')).toBe('video')
  await deleteAllowedDownloadFile(file, root, undefined, async () => { throw new Error('no trash') })
  await expect(access(file)).rejects.toMatchObject({ code: 'ENOENT' })
  await writeFile(file, 'video')
  await expect(deleteAllowedDownloadFile(file, root, undefined, async (p) => { await rm(p); throw new Error('already removed') })).resolves.toBe(resolved)
})

it('rejects invalid files and escaping symlinks, and unlinks only internal symlinks', async (ctx) => {
  root = await mkdtemp(path.join(os.tmpdir(), 'downloads-'))
  const dir = path.join(root, 'downloads')
  await mkdir(dir)
  const outside = path.join(root, 'outside.mkv')
  const target = path.join(dir, 'target.mkv')
  const part = path.join(dir, 'movie.mkv.part')
  const text = path.join(dir, 'note.txt')
  await Promise.all([outside, target, part, text].map((p) => writeFile(p, 'video')))
  for (const invalid of [path.join(dir, '..', 'outside.mkv'), part, text]) {
    await expect(deleteAllowedDownloadFile(invalid, dir)).rejects.toThrow('File video non trovato o non consentito')
  }
  expect(await readFile(outside, 'utf8')).toBe('video')
  const escape = path.join(dir, 'escape.mkv')
  const link = path.join(dir, 'link.mkv')
  try { await symlink(outside, escape); await symlink(target, link) } catch (error) {
    if (!['EPERM', 'EACCES'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error
    ctx.skip()
    return
  }
  await expect(deleteAllowedDownloadFile(escape, dir)).rejects.toThrow('File video non trovato o non consentito')
  expect(await readFile(outside, 'utf8')).toBe('video')
  expect(await deleteAllowedDownloadFile(link, dir)).toBe(path.join(await realpath(dir), 'link.mkv'))
  await expect(access(link)).rejects.toMatchObject({ code: 'ENOENT' })
  expect(await readFile(target, 'utf8')).toBe('video')
})

it('refuses to unlink an external symlink pointing inside the download dir', async (ctx) => {
  root = await mkdtemp(path.join(os.tmpdir(), 'downloads-'))
  const dir = path.join(root, 'downloads')
  await mkdir(dir)
  const target = path.join(dir, 'target.mkv')
  const outsideLink = path.join(root, 'outsideLink.mkv')
  await writeFile(target, 'video')
  try { await symlink(target, outsideLink) } catch (error) {
    if (!['EPERM', 'EACCES'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error
    ctx.skip()
    return
  }
  await expect(deleteAllowedDownloadFile(outsideLink, dir, () => true)).rejects.toThrow('File video non trovato o non consentito')
  await access(outsideLink)
  await access(target)
})

it('only resolves valid contained or completed managed video files', async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'downloads-'))
  const dir = path.join(root, 'downloads')
  await mkdir(dir)
  const inside = path.join(dir, 'movie.mkv')
  const outside = path.join(root, 'outside.mp4')
  const part = path.join(dir, 'movie.mkv.part')
  const text = path.join(dir, 'note.txt')
  await Promise.all([inside, outside, part, text].map((p) => writeFile(p, 'x')))
  expect(await resolveAllowedDownloadFile(inside, dir)).toBe(await realpath(inside))
  expect(await resolveAllowedDownloadFile(outside, dir, (p) => p === outside)).toBe(await realpath(outside))
  for (const invalid of [path.join(dir, '..', 'outside.mp4'), part, text, path.join(dir, 'missing.mkv'), '', '\0']) {
    await expect(resolveAllowedDownloadFile(invalid, dir)).rejects.toThrow('File video non trovato o non consentito')
  }
})
