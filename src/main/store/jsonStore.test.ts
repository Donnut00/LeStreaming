import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
})
