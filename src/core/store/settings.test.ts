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

describe('legacy aiostreams uuid (N02)', () => {
  it('survives unrelated updates until explicitly cleared', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'lestreaming-settings-'))
    try {
      const filePath = join(dir, 'settings.json')
      writeFileSync(filePath, JSON.stringify({ schemaVersion: 1, data: { aiostreams: { uuid: 'legacy-uuid' } } }), 'utf8')
      const store = createSettingsStore({ filePath, debounceMs: 10 })
      expect(store.peekLegacyAioUuid()).toBe('legacy-uuid')
      expect(JSON.stringify(store.get())).not.toContain('legacy-uuid')
      store.update({ player: { volume: 50 } })
      await store.flush()
      expect(createSettingsStore({ filePath }).peekLegacyAioUuid()).toBe('legacy-uuid')
      store.clearLegacyAioUuid()
      await store.flush()
      expect(createSettingsStore({ filePath }).peekLegacyAioUuid()).toBeNull()
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })
})

describe('torrentio providers migration', () => {
  it('migrates old 8-provider default (order-insensitive) to [] and keeps custom lists', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'lestreaming-settings-'))
    try {
      const filePath = join(dir, 'settings.json')
    const oldShuffled = ['ilcorsaronero', 'yts', 'eztv', 'rarbg', '1337x', 'thepiratebay', 'kickasstorrents', 'torrentgalaxy']
    writeFileSync(filePath, JSON.stringify({ schemaVersion: 1, data: { torrentio: { providers: oldShuffled } } }), 'utf8')

    const store = createSettingsStore({ filePath, debounceMs: 10 })
    expect(store.get().torrentio.providers).toEqual([])
    expect(store.consumeTorrentioMigrated?.()).toBe(true)
    expect(store.consumeTorrentioMigrated?.()).toBe(false)
    await store.flush()
    expect(createSettingsStore({ filePath }).consumeTorrentioMigrated?.()).toBe(false)

    const customPath = join(dir, 'custom.json')
    writeFileSync(customPath, JSON.stringify({ schemaVersion: 1, data: { torrentio: { providers: ['yts', 'ilcorsaronero'] } } }), 'utf8')
    const customStore = createSettingsStore({ filePath: customPath, debounceMs: 10 })
      expect(customStore.get().torrentio.providers).toEqual(['yts', 'ilcorsaronero'])
      expect(customStore.consumeTorrentioMigrated?.()).toBe(false)
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })
})
