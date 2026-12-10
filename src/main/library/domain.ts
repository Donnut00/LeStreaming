import type { ContinueWatchingItem, Episode, HistoryItem, MetaPreview, Progress, SeriesWatchStat, Stats, Watched, WatchLaterItem } from '@shared/types'
import { episodeOrder } from '../meta/domain'

export const dayMs = 86_400_000
export interface Snapshot { meta: MetaPreview; videos?: Episode[] }
export interface LibraryData {
  progress: Record<string, Progress>
  peaks: Record<string, Progress>
  recent: Record<string, Record<string, Progress>>
  watched: Record<string, Watched>
  watchLater: WatchLaterItem[]
  history: HistoryItem[]
  meta: Record<string, Snapshot>
}
export const blankLibrary = (): LibraryData => ({ progress: {}, peaks: {}, recent: {}, watched: {}, watchLater: [], history: [], meta: {} })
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
    const type = data.meta[watched.metaId]?.meta.type ?? data.progress[watched.videoId]?.type
    if (type === 'movie') moviesCount++
    if (type === 'series') { episodesCount++; getSeries(watched.metaId).episodesWatched++ }
  }
  for (const p of Object.values(data.peaks)) {
    const seconds = watchSec(p)
    totalWatchSec += seconds
    if (p.type === 'series') getSeries(p.metaId).watchSec += seconds
  }
  for (const bucket of Object.values(data.recent)) {
    last30DaysSec += Math.max(0, ...Object.values(bucket).filter((p) => p.updatedAt >= now - 30 * dayMs && p.updatedAt <= now).map(watchSec))
  }
  return { totalWatchSec, moviesCount, episodesCount, perSeries: [...series.values()].sort((a, b) => b.watchSec - a.watchSec || b.episodesWatched - a.episodesWatched), last30DaysSec }
}
