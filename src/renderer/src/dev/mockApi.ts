/**
 * Development-only fake window.api. Installed by main.tsx ONLY when VITE_MOCK_API === '1'.
 * Never used in production builds.
 */
import type { AccountUser } from '@shared/account'
import {
  DEFAULT_SETTINGS,
  type Episode,
  type InstalledAddon,
  type LibraryStatus,
  type MetaDetail,
  type MetaPreview,
  type Progress,
  type Rating,
  type SetRatingInput,
  type Settings,
  type StreamCandidate,
  type Watched,
  type WatchLaterItem
} from '@shared/types'
import type { LeEventName, LeEvents, WindowApi } from '@shared/ipc'
import { it } from '@shared/i18n/it'
import { isRatingScoreInRange, roundRatingScore } from '@shared/ratingScore'

const IMG = 'https://image.tmdb.org/t/p'
const poster = (p: string): string => `${IMG}/w342${p}`
const back = (p: string): string => `${IMG}/w1280${p}`

type Seed = [id: string, type: 'movie' | 'series', name: string, year: number, rating: number, posterPath: string, backPath: string, genres: string[]]
const SEEDS: Seed[] = [
  ['tt1375666', 'movie', 'Inception', 2010, 8.4, '/ljsZTbVsrQSqZgWeep2B1QiDKuh.jpg', '/s3TBrRGB1iav7gFOCNx3H31MoES.jpg', ['Azione', 'Fantascienza']],
  ['tt0816692', 'movie', 'Interstellar', 2014, 8.4, '/gEU2QniE6E77NI6lCU6MxlNBvIx.jpg', '/xJHokMbljvjADYdit5fK5VQsXEG.jpg', ['Avventura', 'Fantascienza']],
  ['tt0468569', 'movie', 'Il cavaliere oscuro', 2008, 8.5, '/qJ2tW6WMUDux911r6m7haRef0WH.jpg', '/nMKdUUepR0i5zn0y1T4CsSB5chy.jpg', ['Azione', 'Drammatico']],
  ['tt0137523', 'movie', 'Fight Club', 1999, 8.4, '/pB8BM7pdSp6B6Ih7QZ4DrQ3PmJK.jpg', '/hZkgoQYus5vegHoetLkCJzb17zJ.jpg', ['Drammatico']],
  ['tt0110912', 'movie', 'Pulp Fiction', 1994, 8.5, '/d5iIlFn5s0ImszYzBPb8JPIfbXD.jpg', '/suaEOtk1N1sgg2MTM7oZd2cfVp3.jpg', ['Thriller', 'Crimine']],
  ['tt0068646', 'movie', 'Il padrino', 1972, 8.7, '/3bhkrj58Vtu7enYsRolD1fZdja1.jpg', '/tmU7GeKVybMWFButWEGl2M4GeiP.jpg', ['Drammatico', 'Crimine']],
  ['tt0133093', 'movie', 'Matrix', 1999, 8.2, '/f89U3ADr1oiB1s9GkdPOEpXUk5H.jpg', '/fNG7i7RqMErkcqhohV2a6cV1Ehy.jpg', ['Azione', 'Fantascienza']],
  ['tt0111161', 'movie', 'Le ali della libertà', 1994, 8.7, '/lyQBXzOQSuE59IsHyhrp0qIiPAz.jpg', '/kXfqcdQKsToO0OUXHcrrNCHDBzO.jpg', ['Drammatico']],
  ['tt0903747', 'series', 'Breaking Bad', 2008, 8.9, '/ggFHVNu6YYI5L9pCfOacjizRGt.jpg', '/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg', ['Drammatico', 'Crimine']],
  ['tt4574334', 'series', 'Stranger Things', 2016, 8.6, '/49WJfeN0moxb9IPfGn8AIqMGskD.jpg', '/56v2KjBlU4XaOv9rVYEQypROD7P.jpg', ['Fantascienza', 'Mistero']],
  ['tt0944947', 'series', 'Il Trono di Spade', 2011, 8.4, '/1XS1oqL89opfnbLl8WnZY1O1uJx.jpg', '/2OMB0ynKlyIenMJWI2Dy9IWT4c.jpg', ['Fantasy', 'Dramma']],
  ['tt0386676', 'series', 'The Office', 2005, 8.6, '/7DJKHzAi83BmQrWLrYYOqcoKfhR.jpg', '/vNpuAxGTl9HsUbHqam3E9CzqCvX.jpg', ['Commedia']]
]

const PREVIEWS: MetaPreview[] = SEEDS.map(([id, type, name, year, rating, p, b, genres]) => ({
  id, type, name, year, rating, genres, poster: poster(p), background: back(b)
}))

const PLOT =
  'Un gruppo di persone si trova coinvolto in una storia fuori dal comune, fatta di scelte difficili, colpi di scena e personaggi indimenticabili. Una trama pensata per tenerti incollato allo schermo dall’inizio alla fine.'

const STILLS = [
  '/rEJZqQ6k7jLwzKQiZ2LtIN9WbgB.jpg', '/tLdZlCUoSgrXYE5ZTnYIgWkSUXq.jpg', '/uCx2yEdSfRpkjkgvdMQ0JhsWfgz.jpg',
  '/6TeJuYKImOqUlzpQUz1ip3XfQBY.jpg', '/A5mfPYAxQ8tU3Hu5yEi4sK4Vw3Y.jpg'
]

function makeEpisodes(metaId: string): Episode[] {
  const counts = [7, 6, 5]
  const out: Episode[] = []
  counts.forEach((n, s) => {
    for (let e = 1; e <= n; e++) {
      const future = s === 2 && e >= 4
      out.push({
        id: `${metaId}:${s + 1}:${e}`,
        season: s + 1,
        episode: e,
        title: ['Il principio', 'Una scelta difficile', 'Ritorno a casa', 'Nuove alleanze', 'Il segreto', 'La resa dei conti', 'Finale di stagione'][(e - 1) % 7],
        overview: 'I protagonisti affrontano una nuova sfida mentre vecchi segreti tornano a galla e nulla sarà più come prima.',
        thumbnail: `${IMG}/w300${STILLS[(s + e) % STILLS.length]}`,
        released: future ? '2027-03-0' + e : `20${15 + s}-0${e}-12T00:00:00.000Z`,
        runtimeMin: 42 + e
      })
    }
  })
  return out
}

function detail(p: MetaPreview): MetaDetail {
  return {
    ...p,
    description: PLOT,
    runtimeMin: p.type === 'movie' ? 148 : 47,
    released: `${p.year}-01-01`,
    cast: ['Leonardo DiCaprio', 'Joseph Gordon-Levitt', 'Elliot Page', 'Tom Hardy', 'Marion Cotillard'],
    videos: p.type === 'series' ? makeEpisodes(p.id) : undefined
  }
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

export function installMockApi(): void {
  let settings: Settings = structuredClone(DEFAULT_SETTINGS)
  // Start inside the app so screenshots show the real pages; use ?onboarding in the URL to see it.
  settings.onboardingCompleted = !location.search.includes('onboarding') && !location.hash.includes('onboarding')
  settings.tutorials.enabled = location.search.includes('tours')
  const demoUser: AccountUser = { id: 'u1', username: 'demo', displayName: 'Maria Rossi' }
  let loggedIn = !location.search.includes('loggedout')
  const secrets = new Set<string>()
  const watched: Watched[] = [
    { videoId: 'tt0903747:1:1', metaId: 'tt0903747', watchedAt: Date.now() - 86400000 * 3 },
    { videoId: 'tt0903747:1:2', metaId: 'tt0903747', watchedAt: Date.now() - 86400000 * 2 },
    { videoId: 'tt1375666', metaId: 'tt1375666', watchedAt: Date.now() - 86400000 * 9 }
  ]
  const progress: Progress[] = [
    { videoId: 'tt0903747:1:3', metaId: 'tt0903747', type: 'series', positionSec: 1395, durationSec: 2900, updatedAt: Date.now() - 3600000 },
    { videoId: 'tt0816692', metaId: 'tt0816692', type: 'movie', positionSec: 3600, durationSec: 10140, updatedAt: Date.now() - 7200000 }
  ]
  let later: WatchLaterItem[] = PREVIEWS.slice(5, 9).map((p) => ({ ...p }))
  const listeners = new Map<LeEventName, Set<(p: never) => void>>()
  const emit = <E extends LeEventName>(e: E, payload: LeEvents[E]): void => {
    listeners.get(e)?.forEach((cb) => (cb as (p: LeEvents[E]) => void)(payload))
  }
  const addons: InstalledAddon[] = [
    ['com.linvo.cinemeta', 'Cinemeta', 'Cataloghi e informazioni di film e serie.', 'stremio', false],
    ['native.tmdb', 'TMDB', 'Titoli, trame e foto in italiano.', 'native', true],
    ['native.trakt', 'Trakt', 'Consigli e cronologia.', 'native', true],
    ['torrentio', 'Torrentio', 'Cerca i video per te.', 'stremio', true],
    ['aiostreams', 'AIOStreams', 'Tante fonti in una.', 'stremio', true],
    ['org.stremio.opensubtitlesv3', 'OpenSubtitles', 'Sottotitoli.', 'stremio', false]
  ].map(([id, name, description, kind, configurable], order) => ({
    id: id as string,
    manifestUrl: `https://example.invalid/${id}/manifest.json`,
    manifest: { id: id as string, version: '1.0.0', name: name as string, description: description as string, types: ['movie', 'series'], resources: [], catalogs: [] },
    enabled: true,
    kind: kind as 'stremio' | 'native',
    order,
    configurable: configurable as boolean
  }))

  const rows = [
    { key: 'cm:movie:top', title: 'Film popolari', type: 'movie' as const },
    { key: 'cm:series:top', title: 'Serie TV popolari', type: 'series' as const },
    { key: 'tmdb:movie:trending', title: 'Di tendenza questa settimana', type: 'movie' as const },
    { key: 'tmdb:series:top', title: 'Serie più votate', type: 'series' as const }
  ]
  const rowItems = (key: string): MetaPreview[] => {
    const type = rows.find((r) => r.key === key)?.type ?? 'movie'
    return PREVIEWS.filter((p) => p.type === type)
  }

  const streams: StreamCandidate[] = [
    { addonName: 'AIOStreams', url: 'https://cdn.invalid/1', title: 'Inception 2160p', filename: 'Inception.2010.2160p.UHD.BluRay.REMUX.HDR.ITA.ENG.mkv', sizeBytes: 58 * 1024 ** 3, resolution: '2160p', hdr: 'HDR', remux: true, languages: ['ita', 'eng'], cached: true },
    { addonName: 'Torrentio', url: 'https://cdn.invalid/2', title: 'Inception 1080p', filename: 'Inception.2010.1080p.BluRay.x264.ITA.mkv', sizeBytes: 11.2 * 1024 ** 3, resolution: '1080p', hdr: null, remux: false, languages: ['ita'], cached: true },
    { addonName: 'Torrentio', url: 'https://cdn.invalid/3', title: 'Inception 720p', filename: 'Inception.2010.720p.WEB.ENG.mkv', sizeBytes: 2.4 * 1024 ** 3, resolution: '720p', hdr: null, remux: false, languages: ['eng'], cached: false }
  ]

  const ratings = new Map<string, Rating>()
  const impl: Partial<Record<keyof WindowApi, (...a: never[]) => unknown>> = {
    settingsGet: async () => settings,
    settingsUpdate: async (patch: unknown) => {
      const merge = (a: unknown, b: unknown): unknown => {
        if (b && typeof b === 'object' && !Array.isArray(b) && a && typeof a === 'object') {
          const o: Record<string, unknown> = { ...(a as Record<string, unknown>) }
          for (const [k, v] of Object.entries(b)) o[k] = merge(o[k], v)
          return o
        }
        return b
      }
      settings = merge(settings, patch) as Settings
      return settings
    },
    secretsSet: async (k: string) => { secrets.add(k); return { exists: true, masked: '••••1234' } },
    secretsHas: async (k: string) => ({ exists: secrets.has(k), masked: secrets.has(k) ? '••••1234' : null }),
    secretsClear: async (k: string) => { secrets.delete(k) },
    addonsList: async () => addons,
    addonsInstall: async () => { await sleep(500); throw new Error('Link non valido (demo)') },
    addonsUninstall: async (id: string) => { addons.splice(addons.findIndex((a) => a.id === id), 1); emit('addons:changed', {}) },
    addonsToggle: async (id: string, enabled: boolean) => { const a = addons.find((x) => x.id === id)!; a.enabled = enabled; return a },
    addonsReorder: async (ids: string[]) => { ids.forEach((id, i) => { addons.find((a) => a.id === id)!.order = i }); return addons },
    addonsGetConfig: async () => ({}),
    addonsSaveTorrentioConfig: async () => { await sleep(400); return addons[3] },
    addonsOpenTorrentioConfigurator: async () => null,
    addonsProvisionAioStreams: async () => { await sleep(700); return { instance: 'https://aiostreams.elfhosted.com', configured: true, hasPassword: true, lastSyncedAt: Date.now() } },
    addonsImportKeysFromAioMetadata: async () => ({ importedKeys: ['tmdb'] }),
    addonsProvisionAioStreamsJson: async () => ({ instance: 'https://aiostreams.example', configured: true, hasPassword: true, lastSyncedAt: Date.now() }),
    addonsImportKeysFromAioMetadataJson: async () => ({ importedKeys: ['tmdb'] }),
    // ?loggedout starts at the login page (password 'locked'/'down'/'off' simulate errors; user 'local' has local data); ?syncoff shows the offline pill.
    authGetState: async () => (loggedIn ? { status: 'logged-in', user: demoUser, offline: false } : { status: 'logged-out' }),
    authLogin: async (i: { username: string; password: string }) => {
      await sleep(400)
      const err = ({ locked: 'locked', down: 'server-unreachable', off: 'disabled' } as const)[i.password as 'locked']
      if (err) return { ok: false, error: err }
      if (i.password !== 'demo') return { ok: false, error: 'invalid-credentials' }
      loggedIn = true
      return { ok: true, user: demoUser, hasLocalData: i.username === 'local', accountIsEmpty: false }
    },
    accountSetAvatar: async (bytes: Uint8Array, mime: string) => {
      demoUser.avatarDataUrl = `data:${mime};base64,${btoa(String.fromCharCode(...bytes))}`
      demoUser.avatarVersion = (demoUser.avatarVersion ?? 0) + 1
      emit('auth:changed', { status: 'logged-in', user: { ...demoUser }, offline: false })
      return { ok: true }
    },
    accountRemoveAvatar: async () => {
      delete demoUser.avatarDataUrl
      demoUser.avatarVersion = 0
      emit('auth:changed', { status: 'logged-in', user: { ...demoUser }, offline: false })
      return { ok: true }
    },
    accountChangePassword: async (current: string) => (current === 'demo' ? { ok: true } : { ok: false, error: 'Password attuale errata' }),
    authFirstLoginChoice: async () => {},
    authLogout: async (force?: boolean) => {
      if (location.search.includes('pending') && !force) return { ok: false, pending: 3 }
      loggedIn = false
      emit('auth:changed', { status: 'logged-out' })
      return { ok: true }
    },
    syncGetStatus: async () => (location.search.includes('syncoff') ? { phase: 'offline', pending: 3, lastSyncAt: null } : { phase: 'online', pending: 0, lastSyncAt: Date.now() }),
    syncNow: async () => ({ phase: 'online', pending: 0, lastSyncAt: Date.now() }),
    secretsListMasked: async () => [],
    addonsVerifyDebrid: async () => { await sleep(600); return { ok: true, username: 'demo', isPremium: true, premiumUntil: Date.now() + 86400000 * 200 } },
    addonsRefreshDebrid: async () => undefined,
    addonsFindAioStreamsExport: async () => 'C:\\Users\\demo\\Downloads\\aiostreams-config-2026-12-01.json',
    traktDeviceLoginStart: async () => ({ deviceCode: 'dc', userCode: 'A1B2C3D4', verificationUrl: 'https://trakt.tv/activate', expiresIn: 600, interval: 3 }),
    traktDeviceLoginPoll: async () => ({ status: 'pending' }),
    traktDeviceLoginLogout: async () => undefined,
    catalogsListRows: async () => rows.map((r) => ({ key: r.key, addonId: 'mock', type: r.type, catalogId: r.key, title: r.title, extraSupported: { search: false, skip: true, genre: false } })),
    catalogsLoadPage: async (key: string, skip: number) => {
      await sleep(350)
      const items = rowItems(key)
      // Endless-ish: 3 pages of the same titles with different ids.
      const page = Math.floor(skip / items.length)
      if (page >= 3) return { items: [], hasMore: false, nextSkip: skip }
      const mapped = items.map((m) => (page === 0 ? m : { ...m, id: `${m.id}-p${page}` }))
      return { items: mapped, hasMore: page < 2, nextSkip: skip + mapped.length }
    },
    metaGet: async (type: string, id: string) => {
      await sleep(250)
      const p = PREVIEWS.find((x) => x.id === id) ?? PREVIEWS.find((x) => x.type === type)!
      return detail(p)
    },
    search: async (q: string) => {
      await sleep(300)
      const m = PREVIEWS.filter((p) => p.name.toLowerCase().includes(q.toLowerCase()))
      return { movies: m.filter((x) => x.type === 'movie'), series: m.filter((x) => x.type === 'series') }
    },
    streamsFind: async (_t: string, videoId: string, requestId?: string) => {
      await sleep(600)
      emit('streams:partial', { videoId, addonName: 'Torrentio', streams: streams.slice(1), done: false, requestId })
      await sleep(1200)
      return streams
    },
    subtitlesFind: async () => [],
    skipIntroGet: async () => ({}),
    libraryGetContinueWatching: async () => [
      { meta: PREVIEWS[8], videoId: 'tt0903747:1:3', progress: progress[0], updatedAt: progress[0].updatedAt },
      { meta: PREVIEWS[1], videoId: 'tt0816692', progress: progress[1], updatedAt: progress[1].updatedAt },
      { meta: PREVIEWS[9], videoId: 'tt4574334:2:3', nextEpisode: { id: 'tt4574334:2:3', season: 2, episode: 3, title: 'Prossimo' }, updatedAt: Date.now() - 86400000 }
    ],
    libraryGetWatchLater: async () => later,
    libraryAddWatchLater: async (item: MetaPreview) => { if (!later.some((l) => l.id === item.id)) later = [...later, item]; emit('library:changed', {}); return later },
    libraryRemoveWatchLater: async (id: string) => { later = later.filter((l) => l.id !== id); emit('library:changed', {}); return later },
    libraryReorderWatchLater: async (ids: string[]) => { later = ids.map((id) => later.find((l) => l.id === id)!).filter(Boolean); emit('library:changed', {}); return later },
    libraryMarkWatched: async (metaId: string, videoId: string) => { if (!watched.some((w) => w.videoId === videoId)) watched.push({ metaId, videoId, watchedAt: Date.now() }); emit('library:changed', { metaId }) },
    libraryMarkUnwatched: async (metaId: string, videoId: string) => { const i = watched.findIndex((w) => w.videoId === videoId); if (i >= 0) watched.splice(i, 1); emit('library:changed', { metaId }) },
    libraryMarkSeasonWatched: async (metaId: string, _s: number, ids: string[]) => { ids.forEach((videoId) => { if (!watched.some((w) => w.videoId === videoId)) watched.push({ metaId, videoId, watchedAt: Date.now() }) }); emit('library:changed', { metaId }) },
    libraryGetWatchedForMeta: async (id: string) => watched.filter((w) => w.metaId === id),
    libraryGetHistory: async () =>
      watched.map((w) => {
        const p = PREVIEWS.find((x) => x.id === w.metaId)!
        const parts = w.videoId.split(':')
        return { videoId: w.videoId, metaId: w.metaId, type: p.type, title: p.name, poster: p.poster, watchedAt: w.watchedAt, season: parts[1] ? Number(parts[1]) : undefined, episode: parts[2] ? Number(parts[2]) : undefined }
      }),
    libraryGetStats: async () => ({
      totalWatchSec: 3600 * 41 + 25 * 60,
      last30DaysSec: 3600 * 9 + 5 * 60,
      moviesCount: 14,
      episodesCount: 63,
      perSeries: [
        { metaId: 'tt0903747', name: 'Breaking Bad', poster: PREVIEWS[8].poster, watchSec: 3600 * 22, episodesWatched: 29 },
        { metaId: 'tt4574334', name: 'Stranger Things', poster: PREVIEWS[9].poster, watchSec: 3600 * 12, episodesWatched: 16 },
        { metaId: 'tt0386676', name: 'The Office', poster: PREVIEWS[11].poster, watchSec: 3600 * 4, episodesWatched: 12 }
      ]
    }),
    libraryGetProgressForMeta: async (id: string) => progress.filter((p) => p.metaId === id),
    libraryGetRatings: async (metaId: string) => [...ratings.values()].filter((rating) => rating.metaId === metaId),
    libraryGetTitleRatings: async () => [...ratings.values()].filter((rating) => rating.kind === 'title'),
    librarySetRating: async ({ metaId, videoId, score, season, episode, meta }: SetRatingInput): Promise<Rating | null> => {
      if (score !== null && !isRatingScoreInRange(score)) throw new Error(it.ratings.invalidScore)
      const id = videoId ?? metaId
      const rating = score === null ? null : {
        id, metaId, kind: videoId ? 'episode' as const : 'title' as const,
        score: roundRatingScore(score), ratedAt: Date.now(), season, episode,
        meta: videoId ? undefined : meta ?? PREVIEWS.find((item) => item.id === metaId)
      }
      if (rating) ratings.set(id, rating)
      else ratings.delete(id)
      emit('library:changed', { metaId })
      return rating
    },
    libraryGetStatus: async (ids: string[]): Promise<Record<string, LibraryStatus>> => {
      const out: Record<string, LibraryStatus> = {}
      for (const id of ids) {
        out[id] = {
          watched: watched.some((w) => w.metaId === id && w.videoId === id),
          watchLater: later.some((l) => l.id === id),
          inProgress: progress.some((p) => p.metaId === id)
        }
      }
      return out
    },
    playerOpen: async () => undefined,
    playerCommand: async () => undefined,
    playerClose: async () => undefined,
    playerGetSession: async () => null,
    dialogsOpenFile: async () => null,
    dialogsOpenDirectory: async () => null,
    downloadsListFiles: async () => [],
    downloadsPlayFile: async () => { throw new Error('Download non disponibile in anteprima') },
    downloadsDeleteFile: async () => { throw new Error('Download non disponibile in anteprima') },
    downloadsGetState: async () => ({ defaultDir: '', items: [] }),
    downloadsEnqueue: async () => { throw new Error('Download non disponibile in anteprima') },
    downloadsEnqueueBulk: async () => { throw new Error('Download non disponibile in anteprima') },
    downloadsCancel: async () => undefined,
    downloadsClearFinished: async () => undefined,
    downloadsOpenFolder: async () => undefined
  }

  const api = new Proxy(
    {},
    {
      get(_t, prop: string) {
        if (prop === 'on') {
          return <E extends LeEventName>(event: E, cb: (p: LeEvents[E]) => void): (() => void) => {
            const set = listeners.get(event) ?? new Set()
            set.add(cb as (p: never) => void)
            listeners.set(event, set)
            return () => set.delete(cb as (p: never) => void)
          }
        }
        const fn = impl[prop as keyof WindowApi]
        return fn ?? (async () => { throw new Error(`mockApi: ${prop} non implementato`) })
      }
    }
  )
  ;(window as unknown as { api: unknown }).api = api
}
