import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, type InstalledAddon } from '@shared/types'
import { SYNC_COLLECTIONS } from '@shared/sync'
import { blankLibrary, type LibraryData } from '../library/domain'
import {
  addonManifestSecretName,
  applyRecords,
  diffRecords,
  toRecords,
  type SyncState
} from './recordMapping'

const emptyState = (): SyncState => ({
  settings: structuredClone(DEFAULT_SETTINGS),
  addons: [],
  library: blankLibrary()
})

const sampleAddon = (id: string, order: number, manifestUrl = `https://example.test/secret-${id}/manifest.json`): InstalledAddon => ({
  id,
  manifestUrl,
  manifest: {
    id,
    version: '1.0.0',
    name: `Addon ${id}`,
    types: ['movie', 'series'],
    resources: ['stream'],
    catalogs: []
  },
  enabled: true,
  kind: 'stremio',
  order,
  configurable: true
})

describe('recordMapping', () => {
  it('keeps the local download directory out of sync in both directions', () => {
    const state = emptyState()
    state.settings = { ...state.settings, downloadDir: '/local/downloads' }
    expect(toRecords({ settings: state.settings }).some((r) => r.key === 'downloadDir')).toBe(false)
    expect(applyRecords(state, [{ collection: 'settings', key: 'downloadDir', value: '/remote' }]).settings.downloadDir).toBe('/local/downloads')
  })
  it('round-trips settings with leaf fields and arrays as leaves', () => {
    const state: SyncState = {
      ...emptyState(),
      settings: {
        ...structuredClone(DEFAULT_SETTINGS),
        preferredAudio: ['eng', 'ita'],
        player: { ...DEFAULT_SETTINGS.player, volume: 70, muted: true },
        tutorials: { enabled: false, seen: { home: true, library: false } },
        keys: { traktClientId: 'trakt-pub-id' },
        torrentio: { ...DEFAULT_SETTINGS.torrentio, limit: 5, providers: ['yts'] },
        onboardingCompleted: true
      }
    }

    const records = toRecords({ settings: state.settings })
    expect(records.every((r) => r.collection === 'settings')).toBe(true)
    expect(records).toContainEqual({ collection: 'settings', key: 'preferredAudio', value: ['eng', 'ita'] })
    expect(records).toContainEqual({ collection: 'settings', key: 'player.volume', value: 70 })
    expect(records).toContainEqual({ collection: 'settings', key: 'tutorials.seen.home', value: true })
    expect(records).toContainEqual({ collection: 'settings', key: 'keys.traktClientId', value: 'trakt-pub-id' })

    const restored = applyRecords(emptyState(), records)
    expect(restored.settings).toEqual(state.settings)
  })

  it('round-trips addons by id without manifestUrl and exposes secret name mapping', () => {
    expect(addonManifestSecretName('com.stremio.torrentio.addon')).toBe('addon:com.stremio.torrentio.addon:manifestUrl')

    const a1 = sampleAddon('b-addon', 1, 'https://torrentio.test/alldebrid=SECRET_KEY_1/manifest.json')
    const a2 = sampleAddon('a-addon', 0, 'https://aio.test/stremio/UUID_SECRET/ENC_PASS/manifest.json')
    const state: SyncState = { ...emptyState(), addons: [a1, a2] }

    const records = toRecords({ addons: state.addons })
    expect(records.map((r) => r.key)).toEqual(['b-addon', 'a-addon'])
    for (const r of records) {
      expect(r.collection).toBe('addons')
      expect(Object.hasOwn(r.value as object, 'manifestUrl')).toBe(false)
    }

    const secrets = new Map<string, string>([
      [addonManifestSecretName(a1.id), a1.manifestUrl],
      [addonManifestSecretName(a2.id), a2.manifestUrl]
    ])
    // Reverse input record order to verify deterministic order reconstruction.
    const restored = applyRecords(emptyState(), [...records].reverse(), {
      resolveAddonManifestUrl: (id) => secrets.get(addonManifestSecretName(id)) ?? ''
    })
    expect(restored.addons).toEqual([a2, a1])
  })

  it('round-trips all synced library collections and excludes local caches', () => {
    const library: LibraryData = {
      ...blankLibrary(),
      watched: {
        tt1: { metaId: 'tt1', videoId: 'tt1', watchedAt: 1000, runtimeSec: 5400 }
      },
      progress: {
        'tt2:1:1': { videoId: 'tt2:1:1', metaId: 'tt2', type: 'series', positionSec: 300, durationSec: 2700, updatedAt: 2000 }
      },
      watchLater: [
        { id: 'tt3', type: 'movie', name: 'Secondo', addedAt: 500 },
        { id: 'tt4', type: 'series', name: 'Primo', addedAt: 400 }
      ],
      ratings: {
        tt1: { id: 'tt1', metaId: 'tt1', kind: 'title', score: 8.5, ratedAt: 3000, meta: { id: 'tt1', type: 'movie', name: 'Film' } }
      },
      history: [
        { videoId: 'tt1', metaId: 'tt1', type: 'movie', title: 'Film', watchedAt: 1000 }
      ],
      meta: {
        tt1: { meta: { id: 'tt1', type: 'movie', name: 'Film' }, runtimeMin: 90 }
      },
      idAliases: { 'tmdb:movie:1': 'tt1' },
      peaks: {
        'tt2:1:1': { videoId: 'tt2:1:1', metaId: 'tt2', type: 'series', positionSec: 400, durationSec: 2700, updatedAt: 2100 }
      },
      recent: {
        'tt2:1:1': { '1': { videoId: 'tt2:1:1', metaId: 'tt2', type: 'series', positionSec: 400, durationSec: 2700, updatedAt: 2100 } }
      }
    }

    const records = toRecords({ library })
    const collections = new Set(records.map((r) => r.collection))
    expect(collections).toEqual(new Set(['watched', 'progress', 'watchLater', 'ratings', 'history', 'meta']))
    expect(records.find((r) => r.collection === 'watchLater' && r.key === 'tt3')?.value).toMatchObject({ order: 0 })
    expect(records.find((r) => r.collection === 'watchLater' && r.key === 'tt4')?.value).toMatchObject({ order: 1 })

    const base = emptyState()
    base.library.idAliases = { 'tmdb:movie:99': 'tt99' }
    const restored = applyRecords(base, records)
    expect(restored.library.watched).toEqual(library.watched)
    expect(restored.library.progress).toEqual(library.progress)
    expect(restored.library.watchLater).toEqual(library.watchLater)
    expect(restored.library.ratings).toEqual(library.ratings)
    expect(restored.library.history).toEqual(library.history)
    expect(restored.library.meta).toEqual(library.meta)
    // Local caches stay local and are never overwritten by sync.
    expect(restored.library.idAliases).toEqual({ 'tmdb:movie:99': 'tt99' })
  })

  it('round-trips settings.searchHistory as a leaf array (sync#14)', () => {
    const state: SyncState = {
      ...emptyState(),
      settings: { ...structuredClone(DEFAULT_SETTINGS), searchHistory: ['dune', 'breaking bad'] }
    }
    const records = toRecords({ settings: state.settings })
    expect(records).toContainEqual({ collection: 'settings', key: 'searchHistory', value: ['dune', 'breaking bad'] })
    expect(applyRecords(emptyState(), records).settings.searchHistory).toEqual(['dune', 'breaking bad'])
  })

  it('covers every SYNC_COLLECTIONS key in a full state round-trip', () => {
    const full: SyncState = {
      settings: structuredClone(DEFAULT_SETTINGS),
      addons: [sampleAddon('a1', 0)],
      library: {
        ...blankLibrary(),
        watched: { tt1: { metaId: 'tt1', videoId: 'tt1', watchedAt: 1 } },
        progress: { tt2: { videoId: 'tt2', metaId: 'tt2', type: 'movie', positionSec: 10, durationSec: 100, updatedAt: 2 } },
        watchLater: [{ id: 'tt3', type: 'movie', name: 'Three' }],
        ratings: { tt1: { id: 'tt1', metaId: 'tt1', kind: 'title', score: 9, ratedAt: 3 } },
        history: [{ videoId: 'tt1', metaId: 'tt1', type: 'movie', title: 'One', watchedAt: 1 }],
        meta: { tt1: { meta: { id: 'tt1', type: 'movie', name: 'One' } } }
      }
    }
    const records = toRecords(full)
    const present = new Set(records.map((r) => r.collection))
    expect(present).toEqual(new Set(SYNC_COLLECTIONS))
    expect(SYNC_COLLECTIONS).not.toContain('searchHistory')
  })

  it('computes add, change and delete diffs and applies them back to match after', () => {
    const before: SyncState = {
      settings: {
        ...structuredClone(DEFAULT_SETTINGS),
        searchHistory: ['alpha'],
        keys: { traktClientId: 'old-client' },
        tutorials: { enabled: true, seen: { intro: true } }
      },
      addons: [sampleAddon('keep', 0), sampleAddon('drop', 1)],
      library: {
        ...blankLibrary(),
        watched: { tt1: { metaId: 'tt1', videoId: 'tt1', watchedAt: 100 } },
        watchLater: [{ id: 'tt10', type: 'movie', name: 'Ten' }, { id: 'tt20', type: 'movie', name: 'Twenty' }]
      }
    }

    const after: SyncState = {
      settings: {
        ...structuredClone(DEFAULT_SETTINGS),
        searchHistory: ['beta', 'alpha'],
        player: { ...DEFAULT_SETTINGS.player, volume: 42 },
        tutorials: { enabled: true, seen: {} }
      },
      addons: [
        { ...sampleAddon('keep', 0), enabled: false },
        sampleAddon('added', 1)
      ],
      library: {
        ...blankLibrary(),
        watched: { tt2: { metaId: 'tt2', videoId: 'tt2', watchedAt: 200 } },
        watchLater: [{ id: 'tt20', type: 'movie', name: 'Twenty' }],
        idAliases: { 'tmdb:movie:9': 'tt9' }
      }
    }

    const diff = diffRecords(before, after)
    expect(diff).toContainEqual({ collection: 'settings', key: 'player.volume', value: 42 })
    expect(diff).toContainEqual({ collection: 'settings', key: 'keys.traktClientId', value: null })
    expect(diff).toContainEqual({ collection: 'settings', key: 'tutorials.seen.intro', value: null })
    expect(diff).toContainEqual({ collection: 'settings', key: 'searchHistory', value: ['beta', 'alpha'] })
    expect(diff).toContainEqual({ collection: 'addons', key: 'drop', value: null })
    expect(diff).toContainEqual({ collection: 'addons', key: 'added', value: expect.objectContaining({ id: 'added', order: 1 }) })
    expect(diff).toContainEqual({ collection: 'watched', key: 'tt1', value: null })
    expect(diff).toContainEqual({ collection: 'watched', key: 'tt2', value: { metaId: 'tt2', videoId: 'tt2', watchedAt: 200 } })
    expect(diff).toContainEqual({ collection: 'watchLater', key: 'tt10', value: null })
    expect(diff).toContainEqual({ collection: 'watchLater', key: 'tt20', value: { id: 'tt20', type: 'movie', name: 'Twenty', order: 0 } })
    // Local idAliases changes do not emit sync records.
    expect(JSON.stringify(diff)).not.toContain('tmdb:movie:9')

    const applied = applyRecords(before, diff)
    expect(applied.settings).toEqual(after.settings)
    expect(applied.addons.map(({ manifestUrl: _m, ...rest }) => rest)).toEqual(after.addons.map(({ manifestUrl: _m, ...rest }) => rest))
    expect(applied.library.watched).toEqual(after.library.watched)
    expect(applied.library.watchLater).toEqual(after.library.watchLater)
  })

  it('never leaks secrets (manifestUrl or legacy aiostreams.uuid) into records', () => {
    const dirtySettings = {
      ...structuredClone(DEFAULT_SETTINGS),
      aiostreams: { ...DEFAULT_SETTINGS.aiostreams, uuid: 'SECRET_AIO_UUID_XYZ' }
    }
    const state: SyncState = {
      settings: dirtySettings as SyncState['settings'],
      addons: [sampleAddon('tor', 0, 'https://torrentio.strem.fun/alldebrid=SECRET_DEBRID_KEY/manifest.json')],
      library: blankLibrary()
    }
    const serialized = JSON.stringify(toRecords(state))
    expect(serialized).not.toContain('SECRET_DEBRID_KEY')
    expect(serialized).not.toContain('SECRET_AIO_UUID_XYZ')
    expect(serialized).not.toContain('manifestUrl')
  })

  it('ignores prototype-polluting settings keys', () => {
    const next = applyRecords(emptyState(), [
      { collection: 'settings', key: '__proto__.polluted', value: true },
      { collection: 'settings', key: 'constructor.prototype.polluted', value: true }
    ])
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined()
    expect(next.settings).toEqual(DEFAULT_SETTINGS)
  })

  it('sorts watchLater deterministically by finite order then metaId (sync#12)', () => {
    const item = (id: string, order?: unknown) => ({
      collection: 'watchLater' as const,
      key: id,
      value: { type: 'movie', name: `Title ${id}`, ...(order === undefined ? {} : { order }) }
    })
    const devA = applyRecords({ ...emptyState(), library: { ...blankLibrary(), watchLater: [{ id: 'tt20', type: 'movie', name: 'Title tt20' }] } }, [
      item('tt10', 0),
      item('tt30', Number.NaN)
    ])
    const devB = applyRecords({ ...emptyState(), library: { ...blankLibrary(), watchLater: [{ id: 'tt10', type: 'movie', name: 'Title tt10' }] } }, [
      item('tt20', 0),
      item('tt30', Number.NaN)
    ])
    expect(devA.library.watchLater.map((x) => x.id)).toEqual(['tt10', 'tt20', 'tt30'])
    expect(devB.library.watchLater.map((x) => x.id)).toEqual(['tt10', 'tt20', 'tt30'])
  })

  it('ignores unknown settings paths, branch objects and wrong value types (sync#13, sync#14)', () => {
    const next = applyRecords(emptyState(), [
      { collection: 'settings', key: 'unknown.path', value: 1 },
      { collection: 'settings', key: 'subtitles.size', value: { big: true } },
      { collection: 'settings', key: 'aiostreams', value: 'bad-branch' },
      { collection: 'settings', key: 'aiostreams.uuid', value: 'leaked' },
      { collection: 'settings', key: 'player.volume', value: 'loud' },
      { collection: 'settings', key: 'player.hdr', value: 1 },
      { collection: 'settings', key: 'searchHistory', value: 'not-an-array' },
      { collection: 'settings', key: 'searchHistory', value: ['ok', 42] },
      { collection: 'settings', key: 'tutorials.seen.home', value: 'yes' },
      { collection: 'settings', key: 'tutorials.seen.home.extra', value: true },
      { collection: 'settings', key: 'player.muted', value: true },
      { collection: 'settings', key: 'tutorials.seen.home', value: true }
    ])
    expect(next.settings).toEqual({
      ...DEFAULT_SETTINGS,
      player: { ...DEFAULT_SETTINGS.player, muted: true },
      tutorials: { ...DEFAULT_SETTINGS.tutorials, seen: { home: true } }
    })
    expect((next.settings as unknown as Record<string, unknown>)['unknown']).toBeUndefined()
  })
})
