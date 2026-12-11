import { it } from '@shared/i18n/it'
import { isRatingScoreInRange, roundRatingScore } from '@shared/ratingScore'
import type { Episode, MediaType, MetaDetail, MetaPreview, Progress, Rating, SetRatingInput, WatchLaterItem } from '@shared/types'
import type { LibraryService, MetaService } from '../services'
import { createJsonStore } from '../store/jsonStore'
import { orderByIds } from '../addons/order'
import { mapLimited } from '../meta/async'
import { blankLibrary, continueWatching, dayMs, isWatched, knownRuntimeSec, stats, watchSec, type LibraryData } from './domain'

/** Maximum time (ms) a metadata lookup may block a library IPC reply. */
export const META_RESOLVE_TIMEOUT_MS = 5_000

interface LibraryDeps {
  filePath: string
  meta: MetaService
  changed(metaId?: string): void
  now?: () => number
}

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

export function createLibrary({ filePath, meta, changed, now = Date.now }: LibraryDeps) {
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
      return { ...blankLibrary(), ...obj, ratings }
    }
  })
  // Queue an atomic rewrite even when the user only reads their library.
  if (migratedRatings) store.set(store.get())
  const commit = async (update: (data: LibraryData) => void, id?: string): Promise<LibraryData> => {
    const next = store.update((data) => { update(data); return data })
    await store.flush()
    changed(id)
    return next
  }
  const loadDetail = (type: MediaType, id: string): Promise<MetaDetail | null> => withTimeout(meta.get(type, id), META_RESOLVE_TIMEOUT_MS)
  const lookupIds = async (id: string): Promise<Set<string>> => {
    checkId(id)
    const type = id.startsWith('tmdb:series:') ? 'series' : id.startsWith('tmdb:movie:') ? 'movie' : null
    return new Set([id, ...(type ? [await meta.resolveImdbId(type, id).catch(() => null) ?? id] : [])])
  }
  const markMany = async (metaId: string, videoIds: string[], supplied?: MetaPreview, suppliedEpisode?: Episode, season?: number): Promise<void> => {
    checkId(metaId)
    videoIds.forEach(checkId)
    if (!videoIds.length) return
    const cached = store.get().meta[metaId]
    const type = supplied?.type ?? cached?.meta.type ?? (season === undefined ? mediaType(metaId, videoIds[0]) : 'series')
    const detail = cached?.videos?.length ? null : await loadDetail(type, metaId)
    const id = detail?.id ?? metaId
    checkId(id)
    const item = detail ?? cached?.meta ?? supplied ?? { id, name: type === 'series' ? 'Serie' : 'Film', type }
    const videos = detail?.videos ?? cached?.videos
    const at = now()
    await commit((data) => {
      remember(data, id, item, videos)
      for (const videoId of new Set(videoIds)) {
        const episode = suppliedEpisode ?? videos?.find((v) => v.id === videoId)
        if (season !== undefined && videos?.length && episode?.season !== season) continue
        recordWatched(data, id, videoId === metaId && type === 'movie' ? id : videoId, item, at, episode)
      }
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
      await commit((data) => {
        const existing = data.meta[p.metaId]
        // WP3 supplies a lightweight placeholder preview; do not overwrite richer metadata.
        remember(data, p.metaId, existing?.meta ?? preview)
        recordProgress(data, p, now())
        if (isWatched(p)) recordWatched(data, p.metaId, p.videoId, existing?.meta ?? preview, p.updatedAt, episode)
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
      const canonical = { ...item, id: [...aliases].find((id) => /^tt\d+$/.test(id)) ?? item.id }
      return (await commit((data) => {
        remember(data, canonical.id, canonical)
        if (!data.watchLater.some((entry) => aliases.has(entry.id) || entry.id === canonical.id)) data.watchLater.push({ ...extractPreview(canonical), addedAt: now() })
      }, canonical.id)).watchLater
    },
    async removeWatchLater(id: string) {
      const ids = await lookupIds(id)
      return (await commit((data) => { data.watchLater = data.watchLater.filter((item) => !ids.has(item.id)) }, id)).watchLater
    },
    async reorderWatchLater(ids: string[]): Promise<WatchLaterItem[]> {
      return (await commit((data) => { data.watchLater = orderByIds(data.watchLater, ids) })).watchLater
    },
    async markUnwatched(metaId: string, videoId: string) {
      checkId(videoId)
      const ids = await lookupIds(metaId)
      await commit((data) => {
        const corrected = new Set<string>()
        for (const [id, w] of Object.entries(data.watched)) {
          if (ids.has(w.metaId) && (id === videoId || (videoId === metaId && id === w.metaId))) {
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
    }
  }
}
