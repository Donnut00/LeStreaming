import type { Episode, MediaType, MetaDetail, MetaPreview, Progress, WatchLaterItem } from '@shared/types'
import type { LibraryService, MetaService } from '../services'
import { createJsonStore } from '../store/jsonStore'
import { orderByIds } from '../addons/order'
import { mapLimited } from '../meta/async'
import { blankLibrary, continueWatching, dayMs, isWatched, stats, watchSec, type LibraryData } from './domain'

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
  data.meta[id] = { meta: { ...previous?.meta, ...current, id } as MetaPreview, videos: videos?.length ? videos : previous?.videos }
}

function recordWatched(data: LibraryData, metaId: string, videoId: string, meta: MetaPreview, at: number, episode?: Episode): void {
  if (data.watched[videoId]) return
  const ids = meta.type === 'series' ? videoId.match(/:(\d+):(\d+)$/) : null
  data.watched[videoId] = { metaId, videoId, watchedAt: at }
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

export function createLibrary({ filePath, meta, changed, now = Date.now }: LibraryDeps) {
  const store = createJsonStore({ filePath, schemaVersion: 1, defaults: blankLibrary() })
  const commit = async (update: (data: LibraryData) => void, id?: string): Promise<LibraryData> => {
    const next = store.update((data) => { update(data); return data })
    await store.flush()
    changed(id)
    return next
  }
  const loadDetail = (type: MediaType, id: string): Promise<MetaDetail | null> => meta.get(type, id).catch(() => null)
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
    async getStats() { return stats(store.get(), now()) }
  }
}
