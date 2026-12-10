import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '@shared/types'
import { createSettingsStore } from './settings'

describe('settings store', () => {
  let dir: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'lestreaming-settings-'))
  })

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it('deep-merges defaults with partial persisted settings', () => {
    const filePath = join(dir, 'settings.json')
    writeFileSync(
      filePath,
      JSON.stringify({
        schemaVersion: 1,
        data: {
          player: { hdr: false },
          subStyle: { scale: 1.4 }
        }
      }),
      'utf8'
    )

    const store = createSettingsStore({ filePath, debounceMs: 10 })
    const loaded = store.get()

    expect(loaded.player.hdr).toBe(false)
    expect(loaded.player.volume).toBe(DEFAULT_SETTINGS.player.volume)
    expect(loaded.player.hwdec).toBe(DEFAULT_SETTINGS.player.hwdec)
    expect(loaded.subStyle.scale).toBe(1.4)
    expect(loaded.subStyle.posPercent).toBe(DEFAULT_SETTINGS.subStyle.posPercent)
    expect(loaded.preferredAudio).toEqual(DEFAULT_SETTINGS.preferredAudio)
  })

  it('updates nested fields without clobbering siblings and persists across reloads', async () => {
    const filePath = join(dir, 'settings.json')
    const store = createSettingsStore({ filePath, debounceMs: 10 })

    const updated = store.update({
      player: { volume: 75 },
      tutorials: { seen: { home: true } },
      preferredAudio: ['ita']
    })
    await store.flush()

    expect(updated.player.volume).toBe(75)
    expect(updated.player.hdr).toBe(DEFAULT_SETTINGS.player.hdr)
    expect(updated.tutorials.enabled).toBe(true)
    expect(updated.tutorials.seen).toEqual({ home: true })
    expect(updated.preferredAudio).toEqual(['ita'])

    const reloaded = createSettingsStore({ filePath })
    expect(reloaded.get()).toEqual(updated)
  })
})
