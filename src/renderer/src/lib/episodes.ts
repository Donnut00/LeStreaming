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

  const released = eps.filter((e) => isReleased(e, now))
  if (released.length === 0) return null

  const inProgress = progress
    .filter((p) => {
      if (watchedIds.has(p.videoId) || resumePosition(p) <= 0) return false
      const ep = byId.get(p.videoId)
      return ep !== undefined && isReleased(ep, now)
    })
    .sort((a, b) => b.updatedAt - a.updatedAt)[0]
  if (inProgress) {
    return { episode: byId.get(inProgress.videoId)!, resumeSec: resumePosition(inProgress), rewatch: false }
  }

  let lastWatchedIdx = -1
  released.forEach((e, i) => {
    if (watchedIds.has(e.id)) lastWatchedIdx = i
  })
  const after = released.slice(lastWatchedIdx + 1).find((e) => !watchedIds.has(e.id))
  const anyUnwatched = after ?? released.find((e) => !watchedIds.has(e.id))
  if (anyUnwatched) return { episode: anyUnwatched, resumeSec: 0, rewatch: false }
  return { episode: released[0], resumeSec: 0, rewatch: true }
}

/** Extracts { season, episode } from ids like "tt123:2:3" or "tmdb:series:55:2:3". */
export function parseSeasonEpisode(videoId: string): { season: number; episode: number } | null {
  const parts = videoId.split(':')
  if (parts.length < 3) return null
  const season = Number(parts[parts.length - 2])
  const episode = Number(parts[parts.length - 1])
  if (!Number.isInteger(season) || !Number.isInteger(episode) || season < 0 || episode < 0) return null
  return { season, episode }
}

/** Resolves an episode by exact id or, when ids migrated (e.g. tmdb -> imdb), by season & episode number. */
export function resolveEpisode(videos: Episode[] | undefined, videoId: string): Episode | undefined {
  if (!videos || videos.length === 0) return undefined
  const exact = videos.find((v) => v.id === videoId)
  if (exact) return exact
  const parsed = parseSeasonEpisode(videoId)
  if (!parsed) return undefined
  return videos.find((v) => v.season === parsed.season && v.episode === parsed.episode)
}

/** Human-friendly Italian episode label for non-technical users. */
export function episodeLongLabel(ep: Pick<Episode, 'season' | 'episode'>): string {
  return ep.season === 0 ? `Speciale, episodio ${ep.episode}` : `Stagione ${ep.season}, episodio ${ep.episode}`
}

/** "tt123:2:3" -> "S2 E3" (undefined for movies / unknown formats). */
export function videoIdToCode(videoId: string): string | undefined {
  const parsed = parseSeasonEpisode(videoId)
  return parsed ? `S${parsed.season} E${parsed.episode}` : undefined
}

/** "tt123:2:3" -> "Stagione 2, episodio 3" (undefined for movies / unknown formats). */
export function videoIdToLongLabel(videoId: string): string | undefined {
  const parsed = parseSeasonEpisode(videoId)
  return parsed ? episodeLongLabel(parsed) : undefined
}
