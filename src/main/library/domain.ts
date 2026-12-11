import type { ContinueWatchingItem, Episode, HistoryItem, MediaType, MetaPreview, Progress, Rating, SeriesWatchStat, Stats, Watched, WatchLaterItem } from '@shared/types'
import { episodeOrder } from '../meta/domain'

export const dayMs = 86_400_000
/** Fallback runtime in seconds for watched episodes whose duration is unknown (45 minutes). */
export const DEFAULT_EPISODE_RUNTIME_SEC = 45 * 60
/** Fallback runtime in seconds for watched movies whose duration is unknown (110 minutes). */
export const DEFAULT_MOVIE_RUNTIME_SEC = 110 * 60

export interface StoredWatched extends Watched {
  runtimeSec?: number
}
export interface Snapshot { meta: MetaPreview; videos?: Episode[]; runtimeMin?: number }
export interface LibraryData {
  progress: Record<string, Progress>
  peaks: Record<string, Progress>
  recent: Record<string, Record<string, Progress>>
  watched: Record<string, StoredWatched>
  watchLater: WatchLaterItem[]
  history: HistoryItem[]
  meta: Record<string, Snapshot>
  ratings: Record<string, Rating>
  idAliases: Record<string, string>
}
export const blankLibrary = (): LibraryData => ({ progress: {}, peaks: {}, recent: {}, watched: {}, watchLater: [], history: [], meta: {}, ratings: {}, idAliases: {} })
const pct = ({ positionSec, durationSec }: Progress): number => durationSec > 0 ? positionSec / durationSec : 0
export const isWatched = (p: Progress): boolean => pct(p) >= 0.9
export const watchSec = (p: Progress): number => Math.max(0, Math.min(p.positionSec, p.durationSec))
const newest = (a: ContinueWatchingItem, b: ContinueWatchingItem): number => b.updatedAt - a.updatedAt

export function continueWatching(data: LibraryData, now: number): ContinueWatchingItem[] {
  const ongoing: ContinueWatchingItem[] = []
  const ongoingSeries = new Set<string>()
  const lastWatched = new Map<string, number>()
  for (const item of Object.values(data.watched)) lastWatched.set(item.metaId, Math.max(item.watchedAt, lastWatched.get(item.metaId) ?? 0))
  const newestOfSeries = new Map<string, ContinueWatchingItem>()
  const superseded = new Map<string, ContinueWatchingItem>()
  for (const p of Object.values(data.progress)) {
    const snapshot = data.meta[p.metaId]
    if (!snapshot || data.watched[p.videoId] || pct(p) < 0.05 || isWatched(p)) continue
    const item = { meta: snapshot.meta, videoId: p.videoId, progress: p, updatedAt: p.updatedAt }
    if (p.type !== 'series') { ongoing.push(item); continue }
    // One card per series: keep the most recent unfinished episode...
    const current = newestOfSeries.get(p.metaId)
    if (!current || item.updatedAt > current.updatedAt) newestOfSeries.set(p.metaId, item)
  }
  for (const [metaId, item] of newestOfSeries) {
    // ...unless a later episode was finished afterwards: then the next episode is suggested instead.
    if ((lastWatched.get(metaId) ?? 0) > item.updatedAt) { superseded.set(metaId, item); continue }
    ongoing.push(item)
    ongoingSeries.add(metaId)
  }
  const activity = new Map<string, number>()
  for (const item of Object.values(data.watched)) {
    if (data.meta[item.metaId]?.meta.type !== 'series' || ongoingSeries.has(item.metaId)) continue
    activity.set(item.metaId, Math.max(item.watchedAt, activity.get(item.metaId) ?? 0))
  }
  const next: ContinueWatchingItem[] = []
  for (const [metaId, updatedAt] of activity) {
    const { meta, videos } = data.meta[metaId]
    const ordered = (videos ?? []).filter((e) => e.season > 0).sort(episodeOrder)
    let last = ordered.length - 1
    while (last >= 0 && !data.watched[ordered[last].id]) last--
    // When no successor can be built, the unfinished episode stays resumable instead of vanishing.
    const keepInProgress = (): void => { const item = superseded.get(metaId); if (item) ongoing.push(item) }
    if (last < 0) { keepInProgress(); continue }
    const nextEpisode = ordered.slice(last + 1).find((v) => !v.released || !(Date.parse(v.released) > now))
    if (!nextEpisode) { keepInProgress(); continue }
    next.push({ meta, videoId: nextEpisode.id, nextEpisode, updatedAt })
    superseded.delete(metaId)
  }
  return [...ongoing.sort(newest), ...next.sort(newest)]
}

const positiveSec = (sec: number | undefined): number | undefined =>
  typeof sec === 'number' && Number.isFinite(sec) && sec > 0 ? sec : undefined

export function knownRuntimeSec(data: LibraryData, metaId: string, videoId: string, episode?: Episode): number | undefined {
  const epMin = episode?.runtimeMin ?? data.meta[metaId]?.videos?.find((v) => v.id === videoId)?.runtimeMin
  if (epMin && Number.isFinite(epMin) && epMin > 0) return epMin * 60
  const progressDur = positiveSec(data.progress[videoId]?.durationSec) ?? positiveSec(data.peaks[videoId]?.durationSec)
  if (progressDur) return progressDur
  const metaMin = data.meta[metaId]?.runtimeMin
  if (metaMin && Number.isFinite(metaMin) && metaMin > 0) return metaMin * 60
  return undefined
}

export function watchedRuntimeSec(data: LibraryData, w: StoredWatched, type: MediaType): number {
  return positiveSec(w.runtimeSec)
    ?? knownRuntimeSec(data, w.metaId, w.videoId)
    ?? (type === 'movie' ? DEFAULT_MOVIE_RUNTIME_SEC : DEFAULT_EPISODE_RUNTIME_SEC)
}

export function stats(data: LibraryData, now: number): Stats {
  let moviesCount = 0, episodesCount = 0, totalWatchSec = 0, last30DaysSec = 0
  const series = new Map<string, SeriesWatchStat>()
  const getSeries = (metaId: string): SeriesWatchStat => {
    const existing = series.get(metaId)
    if (existing) return existing
    const meta = data.meta[metaId]?.meta
    const entry = { metaId, name: meta?.name ?? 'Serie', poster: meta?.poster, watchSec: 0, episodesWatched: 0 }
    series.set(metaId, entry)
    return entry
  }
  for (const watched of Object.values(data.watched)) {
    const type: MediaType = data.meta[watched.metaId]?.meta.type
      ?? data.progress[watched.videoId]?.type
      ?? data.peaks[watched.videoId]?.type
      ?? (watched.metaId.startsWith('tmdb:series:') || watched.videoId !== watched.metaId ? 'series' : 'movie')
    const sec = watchedRuntimeSec(data, watched, type)
    totalWatchSec += sec
    if (watched.watchedAt >= now - 30 * dayMs && watched.watchedAt <= now) last30DaysSec += sec
    if (type === 'movie') moviesCount++
    if (type === 'series') {
      episodesCount++
      const entry = getSeries(watched.metaId)
      entry.episodesWatched++
      entry.watchSec += sec
    }
  }
  return { totalWatchSec, moviesCount, episodesCount, perSeries: [...series.values()].sort((a, b) => b.watchSec - a.watchSec || b.episodesWatched - a.episodesWatched), last30DaysSec }
}
