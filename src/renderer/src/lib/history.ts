import type { HistoryItem, MediaType } from '@shared/types'

export interface WatchedTitle {
  metaId: string
  type: MediaType
  title: string
  poster?: string
  lastWatchedAt: number
  episodesWatched: number
}

/** Groups history entries by title; series count distinct episodes. Newest first. */
export function groupHistory(history: HistoryItem[]): WatchedTitle[] {
  const map = new Map<string, WatchedTitle & { seen: Set<string> }>()
  for (const h of history) {
    let g = map.get(h.metaId)
    if (!g) {
      g = {
        metaId: h.metaId,
        type: h.type,
        title: h.title,
        poster: h.poster,
        lastWatchedAt: h.watchedAt,
        episodesWatched: 0,
        seen: new Set()
      }
      map.set(h.metaId, g)
    }
    g.seen.add(h.videoId)
    g.episodesWatched = g.seen.size
    if (h.watchedAt > g.lastWatchedAt) {
      g.lastWatchedAt = h.watchedAt
      g.title = h.title || g.title
    }
    if (!g.poster && h.poster) g.poster = h.poster
  }
  return [...map.values()]
    .map(({ seen: _seen, ...rest }) => rest)
    .sort((a, b) => b.lastWatchedAt - a.lastWatchedAt)
}
