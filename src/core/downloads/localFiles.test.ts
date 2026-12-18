import { mkdtemp, mkdir, realpath, rm, symlink, utimes, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { listDownloadedVideos, resolveAllowedDownloadFile } from './localFiles'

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
  await utimes(old, new Date(1000), new Date(1000))
  await utimes(fresh, new Date(2000), new Date(2000))
  try { await symlink(path.join(root, 'outside.mkv'), path.join(dir, 'link.mkv')) } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'EPERM') throw e }
  expect(await listDownloadedVideos(path.join(root, 'missing'))).toEqual([])
  expect(await listDownloadedVideos(dir)).toEqual([
    expect.objectContaining({ filePath: fresh, filename: 'New.mp4', title: 'New', sizeBytes: 5 }),
    expect.objectContaining({ filePath: old, filename: 'Old.MKV', title: 'Old', sizeBytes: 5 })
  ])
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
