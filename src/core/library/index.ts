import { it } from '@shared/i18n/it'
import { isRatingScoreInRange, roundRatingScore } from '@shared/ratingScore'
import type { Episode, LibraryStatus, MediaType, MetaDetail, MetaPreview, Progress, Rating, SetRatingInput, WatchLaterItem } from '@shared/types'
import type { LibraryService, MetaService } from '../services'
import { createJsonStore, type JsonStore } from '../store/jsonStore'
import { orderByIds } from '../addons/order'
import { mapLimited } from '../meta/async'
import { blankLibrary, continueWatching, dayMs, isWatched, knownRuntimeSec, stats, watchSec, type LibraryData } from './domain'

/** Maximum time (ms) a metadata lookup may block a library IPC reply. */
export const META_RESOLVE_TIMEOUT_MS = 5_000
const STATUS_CONCURRENCY = 4
const NEGATIVE_ALIAS_TTL_MS = 10 * 60_000
const MAX_ID_ALIASES = 5_000
const isImdbId = (id: string): boolean => /^tt\d+$/.test(id)

export type LibraryDeps = {
  meta: MetaService
  changed(metaId?: string): void
  now?: () => number
} & ({ store: JsonStore<LibraryData> } | { filePath: string })

const checkId = (id: string): void => {
  if (typeof id !== 'string' || !id || id in Object.prototype || id.length > 512) throw new Error('Identificatore del titolo non valido')
}
const mediaType = (metaId: string, videoId: string): MediaType => metaId.startsWith('tmdb:series:') || videoId !== metaId ? 'series' : 'movie'
const extractPreview = ({ id, type, name, poster, background, year, rating, genres }: MetaPreview): MetaPreview => ({ id, type, name, poster, background, year, rating, genres })
const remember = (data: LibraryData, id: string, item: MetaPreview, videos?: Episode[]): void => {
  const previous = data.meta[id]
  const current = Object.fromEntries(Object.entries(extractPreview(item)).filter(([, value]) => value !== undefined))
  const runtimeMin = (item as Partial<MetaDetail>).runtimeMin ?? previous?.runtimeMin
  data.meta[id] = {
    meta: { ...previous?.meta, ...current, id } as MetaPreview,
    videos: videos?.length ? videos : previous?.videos,
    ...(runtimeMin !== undefined ? { runtimeMin } : {})
  }
}

function recordWatched(data: LibraryData, metaId: string, videoId: string, meta: MetaPreview, at: number, episode?: Episode): void {
  const existing = data.watched[videoId]
  const runtimeSec = knownRuntimeSec(data, metaId, videoId, episode)
  if (existing) {
    if (!existing.runtimeSec && runtimeSec) existing.runtimeSec = runtimeSec
    return
  }
  const ids = meta.type === 'series' ? videoId.match(/:(\d+):(\d+)$/) : null
  data.watched[videoId] = { metaId, videoId, watchedAt: at, ...(runtimeSec ? { runtimeSec } : {}) }
  data.history.push({ metaId, videoId, type: meta.type, title: meta.name, poster: meta.poster, watchedAt: at, season: episode?.season ?? (ids ? Number(ids[1]) : undefined), episode: episode?.episode ?? (ids ? Number(ids[2]) : undefined) })
}

function recordProgress(data: LibraryData, p: Progress, now: number): void {
  const prev = data.progress[p.videoId]
  if (!prev || p.updatedAt >= prev.updatedAt) data.progress[p.videoId] = p
  if (!data.peaks[p.videoId] || watchSec(p) >= watchSec(data.peaks[p.videoId])) data.peaks[p.videoId] = p
  const bucket = data.recent[p.videoId] ??= {}
  const day = String(Math.floor(p.updatedAt / dayMs))
  if (!bucket[day] || watchSec(p) >= watchSec(bucket[day])) bucket[day] = p
  for (const [id, days] of Object.entries(data.recent)) {
    for (const [day, sample] of Object.entries(days)) {
      if (sample.updatedAt < now - 30 * dayMs) delete days[day]
    }
    if (!Object.keys(days).length) delete data.recent[id]
  }
}

const withTimeout = <T>(promise: Promise<T>, ms = META_RESOLVE_TIMEOUT_MS): Promise<T | null> => {
  let timer: NodeJS.Timeout | undefined
  return Promise.race([
    promise.catch(() => null),
    new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), ms) })
  ]).finally(() => { if (timer) clearTimeout(timer) })
}

const rememberAlias = (data: LibraryData, alias: string, canonical: string): boolean => {
  if (!alias || alias === canonical || !isImdbId(canonical)) return false
  if (data.idAliases[alias] === canonical) return false
  const keys = Object.keys(data.idAliases)
  if (keys.length >= MAX_ID_ALIASES) delete data.idAliases[keys[0]]
  data.idAliases[alias] = canonical
  return true
}

const expandAliases = (data: LibraryData, seedIds: Iterable<string>): Set<string> => {
  const all = new Set<string>()
  const canonicals = new Set<string>()
  for (const id of seedIds) {
    all.add(id)
    const mapped = data.idAliases[id]
    if (mapped) {
      all.add(mapped)
      canonicals.add(mapped)
    }
    if (isImdbId(id)) canonicals.add(id)
  }
  for (const [alias, canonical] of Object.entries(data.idAliases)) {
    if (canonicals.has(canonical)) all.add(alias)
  }
  return all
}

const removeFinished = (data: LibraryData, id: string, type: MediaType, videos: Episode[] | undefined, at: number): void => {
  const ids = expandAliases(data, [id])
  if (type === 'series') {
    const released = videos?.filter((v) => v.season !== 0 && v.released && Date.parse(v.released) <= at) ?? []
    if (!released.length || !released.every((v) => Object.values(data.watched).some((w) => {
      if (!ids.has(w.metaId)) return false
      if (w.videoId === v.id) return true
      const suffix = `:${v.season}:${v.episode}`
      return w.videoId.endsWith(suffix) && ids.has(w.videoId.slice(0, -suffix.length))
    }))) return
  }
  data.watchLater = data.watchLater.filter((item) => !ids.has(item.id))
}

export function createLibraryFileStore(filePath: string): JsonStore<LibraryData> {
  let migratedRatings = false
  const store = createJsonStore<LibraryData>({
    filePath,
    schemaVersion: 1,
    defaults: blankLibrary(),
    decode: (raw) => {
      const obj = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Partial<LibraryData>
      const ratings = Object.fromEntries(Object.entries(obj.ratings ?? {}).flatMap(([id, entry]) => {
        if (!entry || !Object.hasOwn(entry, 'stars')) return [[id, entry] as const]
        const { stars, ...rating } = entry as Rating & { stars: number }
        migratedRatings = true
        if (Number.isFinite(rating.score)) return [[id, rating] as const]
        if (Number.isInteger(stars) && stars >= 1 && stars <= 5) return [[id, { ...rating, score: stars * 2 }] as const]
        return []
      }))
      const idAliases = obj.idAliases && typeof obj.idAliases === 'object' && !Array.isArray(obj.idAliases)
        ? Object.fromEntries(Object.entries(obj.idAliases).filter(([k, v]) => typeof k === 'string' && typeof v === 'string' && isImdbId(v)))
        : {}
      return { ...blankLibrary(), ...obj, ratings, idAliases }
    }
  })
  // Queue an atomic rewrite even when the user only reads their library.
  if (migratedRatings) store.set(store.get())
  return store
}

export function createLibrary(deps: LibraryDeps) {
  const { meta, changed, now = Date.now } = deps
  const store = 'store' in deps ? deps.store : createLibraryFileStore(deps.filePath)
  const negativeAliases = new Map<string, number>()
  const inflightAliases = new Map<string, Promise<string | null>>()
  const commit = async (update: (data: LibraryData) => void, id?: string): Promise<LibraryData> => {
    const next = store.update((data) => { update(data); return data })
    await store.flush()
    changed(id)
    return next
  }
  const loadDetail = (type: MediaType, id: string): Promise<MetaDetail | null> => withTimeout(meta.get(type, id), META_RESOLVE_TIMEOUT_MS)
  const resolveCanonical = async (id: string): Promise<{ canonical: string | null; discovered: boolean }> => {
    checkId(id)
    if (isImdbId(id)) return { canonical: id, discovered: false }
    const cached = store.get().idAliases[id]
    if (cached) return { canonical: cached, discovered: false }
    const negExpires = negativeAliases.get(id)
    if (negExpires !== undefined && negExpires > now()) return { canonical: null, discovered: false }
    const type = id.startsWith('tmdb:series:') ? 'series' : id.startsWith('tmdb:movie:') ? 'movie' : null
    if (!type) return { canonical: null, discovered: false }
    let inflight = inflightAliases.get(id)
    let isOwner = false
    if (!inflight) {
      isOwner = true
      inflight = withTimeout(meta.resolveImdbId(type, id), META_RESOLVE_TIMEOUT_MS)
        .then((res) => (res && isImdbId(res) ? res : null))
        .finally(() => { inflightAliases.delete(id) })
      inflightAliases.set(id, inflight)
    }
    const resolved = await inflight
    if (resolved) {
      negativeAliases.delete(id)
      return { canonical: resolved, discovered: isOwner }
    }
    if (isOwner) negativeAliases.set(id, now() + NEGATIVE_ALIAS_TTL_MS)
    return { canonical: null, discovered: false }
  }
  const lookupIds = async (id: string): Promise<Set<string>> => {
    const { canonical, discovered } = await resolveCanonical(id)
    if (discovered && canonical) {
      store.update((data) => { rememberAlias(data, id, canonical); return data })
    }
    return expandAliases(store.get(), canonical ? [id, canonical] : [id])
  }
  const markMany = async (metaId: string, videoIds: string[], supplied?: MetaPreview, suppliedEpisode?: Episode, season?: number): Promise<void> => {
    checkId(metaId)
    videoIds.forEach(checkId)
    if (!videoIds.length) return
    const { canonical } = await resolveCanonical(metaId)
    const baseId = canonical ?? metaId
    const cached = store.get().meta[baseId] ?? store.get().meta[metaId]
    const type = supplied?.type ?? cached?.meta.type ?? (season === undefined ? mediaType(metaId, videoIds[0]) : 'series')
    // shortcut: unavailable metadata keeps the series in watch later; retry when another episode is marked.
    const detail = cached?.videos?.length ? null : await loadDetail(type, baseId)
    const id = (detail?.id && isImdbId(detail.id) ? detail.id : canonical) ?? detail?.id ?? metaId
    checkId(id)
    const item = detail ?? cached?.meta ?? supplied ?? { id, name: type === 'series' ? 'Serie' : 'Film', type }
    const videos = detail?.videos ?? cached?.videos
    const at = now()
    await commit((data) => {
      rememberAlias(data, metaId, id)
      remember(data, id, item, videos)
      for (const videoId of new Set(videoIds)) {
        const episode = suppliedEpisode ?? videos?.find((v) => v.id === videoId)
        if (season !== undefined && videos?.length && episode?.season !== season) continue
        recordWatched(data, id, videoId === metaId && type === 'movie' ? id : videoId, item, at, episode)
      }
      removeFinished(data, id, type, videos, at)
    }, id)
  }
  const service: LibraryService = {
    async saveProgress({ progress, meta: preview, episode }) {
      checkId(progress.metaId); checkId(progress.videoId)
      const p = {
        ...progress,
        positionSec: Number.isFinite(progress.positionSec) ? Math.max(0, progress.positionSec) : 0,
        durationSec: Number.isFinite(progress.durationSec) ? Math.max(0, progress.durationSec) : 0,
        updatedAt: Number.isFinite(progress.updatedAt) ? progress.updatedAt : now()
      }
      const watched = isWatched(p)
      const ids = watched ? await lookupIds(p.metaId) : new Set([p.metaId])
      const state = store.get()
      const cachedVideos = [...ids].map((id) => state.meta[id]?.videos).find((videos) => videos?.length)
      const needsVideos = watched && p.type === 'series' && !cachedVideos && state.watchLater.some((item) => ids.has(item.id))
      // shortcut: unavailable metadata keeps the series in watch later; retry when another episode is marked.
      const detail = needsVideos ? await loadDetail('series', [...ids].find(isImdbId) ?? p.metaId) : null
      await commit((data) => {
        const existing = data.meta[p.metaId]
        // WP3 supplies a lightweight placeholder preview; do not overwrite richer metadata.
        remember(data, p.metaId, existing?.meta ?? preview, detail?.videos ?? cachedVideos)
        recordProgress(data, p, now())
        if (watched) {
          recordWatched(data, p.metaId, p.videoId, existing?.meta ?? preview, p.updatedAt, episode)
          removeFinished(data, p.metaId, p.type, detail?.videos ?? cachedVideos, now())
        }
      }, p.metaId)
    },
    markWatched: (metaId, videoId, item, episode) => markMany(metaId, [videoId], item, episode),
    async getProgress(videoId) { checkId(videoId); return store.get().progress[videoId] ?? null }
  }
  return {
    ...service,
    async getContinueWatching() {
      const initial = store.get()
      const ids = new Set([...Object.values(initial.watched).map((w) => w.metaId), ...Object.values(initial.progress).map((p) => p.metaId)])
      const fetched = await mapLimited([...ids].filter((id) => {
        const cached = initial.meta[id]
        return cached && (!cached.meta.poster || (cached.meta.type === 'series' && !cached.videos?.length))
      }), async (id) => ({ id, detail: await loadDetail(initial.meta[id].meta.type, id) }))
      if (fetched.some(({ detail }) => detail)) {
        // Lazy enrichment is a cache fill, not a user-visible mutation event.
        store.update((data) => {
          for (const { id, detail: m } of fetched) if (m && data.meta[id]) {
            remember(data, id, m, m.videos)
            data.history = data.history.map((h) => h.metaId === id ? { ...h, title: m.name, poster: m.poster ?? h.poster } : h)
          }
          return data
        })
        await store.flush()
      }
      return continueWatching(store.get(), now())
    },
    async getWatchLater() { return store.get().watchLater },
    async addWatchLater(item: MetaPreview) {
      const aliases = await lookupIds(item.id)
      // Store the canonical IMDb id so tmdb:* and tt* entries of the same title never duplicate.
      const canonicalId = [...aliases].find(isImdbId) ?? item.id
      const canonical = { ...item, id: canonicalId }
      return (await commit((data) => {
        rememberAlias(data, item.id, canonicalId)
        remember(data, canonical.id, canonical)
        if (!data.watchLater.some((entry) => aliases.has(entry.id) || entry.id === canonical.id)) data.watchLater.push({ ...extractPreview(canonical), addedAt: now() })
      }, canonical.id)).watchLater
    },
    async removeWatchLater(id: string) {
      const ids = await lookupIds(id)
      return (await commit((data) => {
        const allIds = expandAliases(data, ids)
        data.watchLater = data.watchLater.filter((item) => !allIds.has(item.id))
      }, id)).watchLater
    },
    async reorderWatchLater(ids: string[]): Promise<WatchLaterItem[]> {
      return (await commit((data) => { data.watchLater = orderByIds(data.watchLater, ids) })).watchLater
    },
    async markUnwatched(metaId: string, videoId: string) {
      checkId(videoId)
      const ids = await lookupIds(metaId)
      await commit((data) => {
        const allIds = expandAliases(data, ids)
        const isMovieUnwatch = videoId === metaId || allIds.has(videoId)
        const corrected = new Set<string>()
        for (const [id, w] of Object.entries(data.watched)) {
          if (allIds.has(w.metaId) && (id === videoId || (isMovieUnwatch && allIds.has(id)))) {
            delete data.watched[id]
            corrected.add(id)
          }
        }
        data.history = data.history.filter((entry) => !corrected.has(entry.videoId))
        // Keep peaks/recent (viewing stats) but drop the resume point so the bar and "Riprendi" reset.
        for (const id of corrected) delete data.progress[id]
      }, metaId)
    },
    markSeasonWatched: (id: string, season: number, videoIds: string[]) => markMany(id, videoIds, undefined, undefined, season),
    async getWatchedForMeta(id: string) {
      const ids = await lookupIds(id)
      return Object.values(store.get().watched).filter((w) => ids.has(w.metaId))
    },
    async getProgressForMeta(id: string) {
      const ids = await lookupIds(id)
      return Object.values(store.get().progress).filter((p) => ids.has(p.metaId))
    },
    flush: () => store.flush(),
    async getHistory() { return store.get().history.sort((a, b) => b.watchedAt - a.watchedAt) },
    async getStats() {
      const initial = store.get()
      const missingMetaIds = new Set<string>()
      for (const w of Object.values(initial.watched)) {
        if (w.runtimeSec && w.runtimeSec > 0) continue
        if (knownRuntimeSec(initial, w.metaId, w.videoId)) continue
        missingMetaIds.add(w.metaId)
      }
      if (missingMetaIds.size) {
        const resolved = await mapLimited([...missingMetaIds], async (id) => {
          const type = initial.meta[id]?.meta.type ?? mediaType(id, Object.values(initial.watched).find((w) => w.metaId === id)?.videoId ?? id)
          return { id, detail: await loadDetail(type, id) }
        })
        if (resolved.some(({ detail }) => detail)) {
          store.update((data) => {
            for (const { id, detail } of resolved) {
              if (!detail) continue
              remember(data, id, detail, detail.videos)
            }
            for (const w of Object.values(data.watched)) {
              if (w.runtimeSec && w.runtimeSec > 0) continue
              const sec = knownRuntimeSec(data, w.metaId, w.videoId)
              if (sec) w.runtimeSec = sec
            }
            return data
          })
          await store.flush()
        }
      }
      return stats(store.get(), now())
    },
    async getRatings(metaId: string): Promise<Rating[]> {
      const ids = await lookupIds(metaId)
      return Object.values(store.get().ratings)
        .filter((r) => ids.has(r.metaId))
        .sort((a, b) => b.ratedAt - a.ratedAt)
    },
    async getTitleRatings(): Promise<Rating[]> {
      return Object.values(store.get().ratings)
        .filter((r) => r.kind === 'title')
        .sort((a, b) => b.ratedAt - a.ratedAt)
    },
    async setRating(input: SetRatingInput): Promise<Rating | null> {
      checkId(input.metaId)
      if (input.videoId !== undefined) checkId(input.videoId)
      const score = input.score
      if (score !== null && !isRatingScoreInRange(score)) throw new Error(it.ratings.invalidScore)
      const aliases = await lookupIds(input.metaId)
      const canonicalMetaId = [...aliases].find((id) => /^tt\d+$/.test(id)) ?? input.metaId
      const kind: Rating['kind'] = input.videoId ? 'episode' : 'title'
      const id = input.videoId ?? canonicalMetaId
      let saved: Rating | null = null
      await commit((data) => {
        if (score === null) {
          delete data.ratings[id]
          if (kind === 'title') {
            for (const [k, r] of Object.entries(data.ratings)) {
              if (r.kind === 'title' && aliases.has(r.metaId)) delete data.ratings[k]
            }
          }
          return
        }
        let metaPreview: MetaPreview | undefined
        if (kind === 'title') {
          if (input.meta) remember(data, canonicalMetaId, { ...input.meta, id: canonicalMetaId })
          const cached = data.meta[canonicalMetaId]?.meta ?? [...aliases].map((a) => data.meta[a]?.meta).find(Boolean)
          metaPreview = input.meta
            ? extractPreview({ ...input.meta, id: canonicalMetaId })
            : cached ? extractPreview({ ...cached, id: canonicalMetaId }) : undefined
          for (const [k, r] of Object.entries(data.ratings)) {
            if (k !== id && r.kind === 'title' && aliases.has(r.metaId)) delete data.ratings[k]
          }
        }
        saved = {
          id,
          metaId: canonicalMetaId,
          kind,
          score: roundRatingScore(score),
          ratedAt: now(),
          ...(input.season !== undefined ? { season: input.season } : {}),
          ...(input.episode !== undefined ? { episode: input.episode } : {}),
          ...(kind === 'title' && metaPreview ? { meta: metaPreview } : {})
        }
        data.ratings[id] = saved
      }, canonicalMetaId)
      return saved
    },
    async getStatus(ids: string[]): Promise<Record<string, LibraryStatus>> {
      const unique = [...new Set(ids)]
      unique.forEach(checkId)
      const resolvedEntries = await mapLimited(unique, async (id) => {
        const { canonical, discovered } = await resolveCanonical(id)
        return { id, canonical, discovered }
      }, STATUS_CONCURRENCY)
      const discovered = resolvedEntries.filter((e): e is { id: string; canonical: string; discovered: true } => e.discovered && e.canonical !== null)
      if (discovered.length) {
        // Cache fill only: do not emit library:changed.
        let changedAliases = false
        store.update((data) => {
          for (const { id, canonical } of discovered) {
            if (rememberAlias(data, id, canonical)) changedAliases = true
          }
          return data
        })
        if (changedAliases) await store.flush()
      }
      const data = store.get()
      const watchedMovies = new Set<string>()
      for (const w of Object.values(data.watched)) {
        const type: MediaType = data.meta[w.metaId]?.meta.type
          ?? data.progress[w.videoId]?.type
          ?? data.peaks[w.videoId]?.type
          ?? (w.metaId.startsWith('tmdb:series:') || w.videoId !== w.metaId ? 'series' : 'movie')
        if (type !== 'movie') continue
        watchedMovies.add(w.metaId)
        if (data.idAliases[w.metaId]) watchedMovies.add(data.idAliases[w.metaId])
      }
      const watchLaterSet = new Set<string>()
      for (const item of data.watchLater) {
        watchLaterSet.add(item.id)
        if (data.idAliases[item.id]) watchLaterSet.add(data.idAliases[item.id])
      }
      const inProgressSet = new Set<string>()
      for (const p of Object.values(data.progress)) {
        if (data.watched[p.videoId] || p.durationSec <= 0 || p.positionSec / p.durationSec < 0.05 || isWatched(p)) continue
        inProgressSet.add(p.metaId)
        if (data.idAliases[p.metaId]) inProgressSet.add(data.idAliases[p.metaId])
      }
      const out: Record<string, LibraryStatus> = {}
      for (const { id, canonical } of resolvedEntries) {
        const target = canonical ?? data.idAliases[id] ?? id
        out[id] = {
          watched: watchedMovies.has(id) || watchedMovies.has(target),
          watchLater: watchLaterSet.has(id) || watchLaterSet.has(target),
          inProgress: inProgressSet.has(id) || inProgressSet.has(target)
        }
      }
      return out
    }
  }
}
