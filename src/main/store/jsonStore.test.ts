import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { rename } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createJsonStore } from './jsonStore'

interface SampleData {
  count: number
  tags: string[]
}

describe('jsonStore', () => {
  let dir: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'lestreaming-jsonstore-'))
  })

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it('returns defaults when file does not exist and writes atomically on flush', async () => {
    const filePath = join(dir, 'sample.json')
    const store = createJsonStore<SampleData>({
      filePath,
      schemaVersion: 1,
      defaults: { count: 0, tags: [] },
      debounceMs: 20
    })

    expect(store.get()).toEqual({ count: 0, tags: [] })

    store.set({ count: 3, tags: ['it'] })
    await store.flush()

    const raw = JSON.parse(readFileSync(filePath, 'utf8'))
    expect(raw).toEqual({ schemaVersion: 1, data: { count: 3, tags: ['it'] } })

    const reloaded = createJsonStore<SampleData>({
      filePath,
      schemaVersion: 1,
      defaults: { count: 0, tags: [] }
    })
    expect(reloaded.get()).toEqual({ count: 3, tags: ['it'] })
  })

  it('debounces rapid writes into a single disk write', async () => {
    const filePath = join(dir, 'debounced.json')
    const store = createJsonStore<SampleData>({
      filePath,
      schemaVersion: 1,
      defaults: { count: 0, tags: [] },
      debounceMs: 30
    })

    store.set({ count: 1, tags: [] })
    store.set({ count: 2, tags: ['a'] })
    store.set({ count: 5, tags: ['a', 'b'] })

    await new Promise((r) => setTimeout(r, 80))

    const raw = JSON.parse(readFileSync(filePath, 'utf8'))
    expect(raw.data).toEqual({ count: 5, tags: ['a', 'b'] })
  })

  it('falls back to defaults on corrupt json and migrates older schema versions', () => {
    const corruptPath = join(dir, 'corrupt.json')
    writeFileSync(corruptPath, '{not valid json', 'utf8')

    const corruptStore = createJsonStore<SampleData>({
      filePath: corruptPath,
      schemaVersion: 1,
      defaults: { count: 7, tags: ['fallback'] }
    })
    expect(corruptStore.get()).toEqual({ count: 7, tags: ['fallback'] })

    const oldPath = join(dir, 'old.json')
    writeFileSync(oldPath, JSON.stringify({ schemaVersion: 1, data: { count: 10 } }), 'utf8')

    const migrated = createJsonStore<SampleData>({
      filePath: oldPath,
      schemaVersion: 2,
      defaults: { count: 0, tags: [] },
      migrate: (raw, fromVersion) => {
        if (fromVersion === 1) {
          const prev = raw as { count: number }
          return { count: prev.count, tags: ['migrated'] }
        }
        return { count: 0, tags: [] }
      }
    })
    expect(migrated.get()).toEqual({ count: 10, tags: ['migrated'] })
  })

  it('keeps the data dirty when the write fails, retries on the next flush and leaves no tmp file (core#11)', async () => {
    const filePath = join(dir, 'blocked.json')
    mkdirSync(filePath) // rename onto a directory fails like a locked file would
    const store = createJsonStore<SampleData>({ filePath, schemaVersion: 1, defaults: { count: 0, tags: [] }, debounceMs: 1000 })
    store.set({ count: 9, tags: [] })
    await expect(store.flush()).rejects.toBeTruthy()
    expect(readdirSync(dir).filter((name) => name.endsWith('.tmp'))).toEqual([])
    rmSync(filePath, { recursive: true })
    await store.flush()
    expect(JSON.parse(readFileSync(filePath, 'utf8')).data).toEqual({ count: 9, tags: [] })
  })

  it('retries a transient EPERM/EBUSY rename (core#11)', async () => {
    const filePath = join(dir, 'busy.json')
    const store = createJsonStore<SampleData>({ filePath, schemaVersion: 1, defaults: { count: 0, tags: [] }, debounceMs: 1000, renameFile: (() => {
      let calls = 0
      return async (from: string, to: string) => {
        if (++calls < 3) throw Object.assign(new Error('busy'), { code: 'EBUSY' })
        await rename(from, to)
      }
    })() })
    store.set({ count: 4, tags: [] })
    await store.flush()
    expect(JSON.parse(readFileSync(filePath, 'utf8')).data.count).toBe(4)
  })

  it('preserves corrupt file as .corrupt-* before returning defaults and subsequent writes do not touch it (audit#2)', async () => {
    const filePath = join(dir, 'library.json')
    const junk = '{corrupt-junk!'
    writeFileSync(filePath, junk, 'utf8')

    const store = createJsonStore<SampleData>({ filePath, schemaVersion: 1, defaults: { count: 0, tags: [] }, debounceMs: 20 })
    expect(store.get()).toEqual({ count: 0, tags: [] })

    const corruptFiles = readdirSync(dir).filter((name) => name.startsWith('library.json.corrupt-'))
    expect(corruptFiles).toHaveLength(1)
    const corruptPath = join(dir, corruptFiles[0])
    expect(readFileSync(corruptPath, 'utf8')).toBe(junk)

    store.set({ count: 1, tags: ['fresh'] })
    await store.flush()
    expect(readFileSync(corruptPath, 'utf8')).toBe(junk)
  })
})
