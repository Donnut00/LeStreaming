import type { Episode, Progress } from '@shared/types'

export interface SeasonGroup {
  season: number
  episodes: Episode[]
}

export function isReleased(ep: Episode, now: number = Date.now()): boolean {
  if (!ep.released) return true
  const t = Date.parse(ep.released)
  return Number.isNaN(t) ? true : t <= now
}

export function sortEpisodes(videos: Episode[]): Episode[] {
  return [...videos].sort((a, b) => a.season - b.season || a.episode - b.episode)
}

/** Groups episodes by season; regular seasons ascending, specials (season 0) last. */
export function groupSeasons(videos: Episode[] | undefined): SeasonGroup[] {
  const map = new Map<number, Episode[]>()
  for (const v of sortEpisodes(videos ?? [])) {
    const list = map.get(v.season) ?? []
    list.push(v)
    map.set(v.season, list)
  }
  const groups = [...map.entries()].map(([season, episodes]) => ({ season, episodes }))
  return groups.sort((a, b) => (a.season === 0 ? 1 : b.season === 0 ? -1 : a.season - b.season))
}

export function seasonLabel(season: number): string {
  return season === 0 ? 'Speciali' : `Stagione ${season}`
}

export function episodeCode(ep: Pick<Episode, 'season' | 'episode'>): string {
  return `S${ep.season} E${ep.episode}`
}

export interface WatchedSummary {
  watched: number
  total: number
  remaining: number
}

/** Counts released, regular (non-special) episodes. */
export function watchedSummary(
  videos: Episode[] | undefined,
  watchedIds: ReadonlySet<string>,
  now: number = Date.now()
): WatchedSummary {
  const counted = (videos ?? []).filter((e) => e.season > 0 && isReleased(e, now))
  const watched = counted.filter((e) => watchedIds.has(e.id)).length
  return { watched, total: counted.length, remaining: counted.length - watched }
}

/** Progress ratio above which an episode counts as finished. */
export const FINISHED_RATIO = 0.9
/** Minimum seconds watched before offering "Riprendi". */
export const MIN_RESUME_SEC = 30

/** Seconds to resume from, or 0 when there is nothing worth resuming. */
export function resumePosition(p: Progress | undefined): number {
  if (!p || p.durationSec <= 0) return 0
  if (p.positionSec < MIN_RESUME_SEC) return 0
  if (p.positionSec / p.durationSec >= FINISHED_RATIO) return 0
  return Math.floor(p.positionSec)
}

export interface NextToPlay {
  episode: Episode
  resumeSec: number
  /** Every released episode is already watched: replaying from the start. */
  rewatch: boolean
}

/**
 * Which episode the main button should play: the in-progress one (most recent), else the first
 * unwatched released episode after the last watched one, else the first unwatched, else the first.
 */
export function nextEpisodeToPlay(
  videos: Episode[] | undefined,
  watchedIds: ReadonlySet<string>,
  progress: Progress[],
  now: number = Date.now()
): NextToPlay | null {
  const eps = sortEpisodes(videos ?? []).filter((e) => e.season > 0)
  if (eps.length === 0) return null
  const byId = new Map(eps.map((e) => [e.id, e]))

  const inProgress = progress
    .filter((p) => !watchedIds.has(p.videoId) && byId.has(p.videoId) && resumePosition(p) > 0)
    .sort((a, b) => b.updatedAt - a.updatedAt)[0]
  if (inProgress) {
    return { episode: byId.get(inProgress.videoId)!, resumeSec: resumePosition(inProgress), rewatch: false }
  }

  const released = eps.filter((e) => isReleased(e, now))
  let lastWatchedIdx = -1
  released.forEach((e, i) => {
    if (watchedIds.has(e.id)) lastWatchedIdx = i
  })
  const after = released.slice(lastWatchedIdx + 1).find((e) => !watchedIds.has(e.id))
  const anyUnwatched = after ?? released.find((e) => !watchedIds.has(e.id))
  if (anyUnwatched) return { episode: anyUnwatched, resumeSec: 0, rewatch: false }
  const first = released[0] ?? eps[0]
  return { episode: first, resumeSec: 0, rewatch: true }
}

/** "tt123:2:3" -> "S2 E3" (undefined for movies / unknown formats). */
export function videoIdToCode(videoId: string): string | undefined {
  const parts = videoId.split(':')
  if (parts.length < 3) return undefined
  const season = Number(parts[parts.length - 2])
  const episode = Number(parts[parts.length - 1])
  if (!Number.isInteger(season) || !Number.isInteger(episode)) return undefined
  return `S${season} E${episode}`
}
