import type { CatalogPage, Episode, MediaType, MetaDetail, MetaPreview } from '@shared/types'

export const object = (value: unknown): Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
export const array = (value: unknown): unknown[] => Array.isArray(value) ? value : []
export const text = (value: unknown): string | undefined => typeof value === 'string' && value.trim() ? value.trim() : undefined
export const number = (value: unknown): number | undefined => {
  const n = typeof value === 'number' ? value : text(value) === undefined ? NaN : Number(value)
  return Number.isFinite(n) ? n : undefined
}
export const imdbId = (value: unknown): string | undefined => {
  const id = text(value)
  return id && /^tt\d+$/.test(id) ? id : undefined
}
const strings = (value: unknown): string[] | undefined => {
  const items = array(value).map(text).filter((s): s is string => Boolean(s))
  return items.length ? items : undefined
}
const yearOf = (...values: unknown[]): number | undefined => {
  for (const value of values) {
    const year = String(value ?? '').match(/^\d{4}(?!\d)/)?.[0]
    if (year) return Number(year)
  }
  return undefined
}
const positive = (value: unknown): number | undefined => {
  const n = number(value)
  return n !== undefined && n > 0 ? n : undefined
}
const runtime = (value: unknown): number | undefined => {
  const min = text(value)?.match(/^(\d+)\s*min\b/i)?.[1]
  return positive(min ?? value)
}

export function stremioPreview(value: unknown, type: MediaType): MetaPreview | null {
  const m = object(value)
  const id = text(m.id), name = text(m.name)
  if (!id || !name) return null
  return { id, type, name, poster: text(m.poster), background: text(m.background), year: yearOf(m.year, m.releaseInfo, m.released), rating: number(m.imdbRating ?? m.rating), genres: strings(m.genres ?? m.genre) }
}

function stremioEpisode(value: unknown): Episode | null {
  const v = object(value)
  const id = text(v.id), season = number(v.season), episode = number(v.episode)
  if (!id || season === undefined || episode === undefined) return null
  return { id, season, episode, title: text(v.title) ?? text(v.name) ?? '', overview: text(v.overview) ?? text(v.description), thumbnail: text(v.thumbnail), released: text(v.released), runtimeMin: runtime(v.runtimeMin ?? v.runtime) }
}

export function stremioDetail(value: unknown, type: MediaType): MetaDetail | null {
  const preview = stremioPreview(value, type)
  if (!preview) return null
  const m = object(value)
  return { ...preview, description: text(m.description) ?? '', runtimeMin: runtime(m.runtimeMin ?? m.runtime), released: text(m.released), cast: strings(m.cast), logo: text(m.logo), videos: type === 'series' ? array(m.videos).map(stremioEpisode).filter(present) : undefined }
}

export function present<T>(v: T | null | undefined): v is T { return v !== null && v !== undefined }
export const tmdbImage = (value: unknown, size: 'w342' | 'w780' | 'w1280' | 'original'): string | undefined => {
  const path = text(value)
  return path?.startsWith('/') ? `https://image.tmdb.org/t/p/${size}${path}` : undefined
}
export const tmdbKey = (type: MediaType, id: number): string => `tmdb:${type}:${id}`
export const readTmdbId = (type: MediaType, id: string): number | null => {
  const match = id.match(/^tmdb:(movie|series):(\d+)$/)
  const n = Number(match?.[2])
  return match?.[1] === type && Number.isSafeInteger(n) && n > 0 ? n : null
}
export function tmdbPreview(value: unknown, type: MediaType): MetaPreview | null {
  const m = object(value)
  const id = positive(m.id), name = text(type === 'movie' ? m.title : m.name)
  if (!id || !name) return null
  return { id: tmdbKey(type, id), name, type, poster: tmdbImage(m.poster_path, 'w342'), background: tmdbImage(m.backdrop_path, 'w1280'), year: yearOf(m.release_date, m.first_air_date), rating: positive(m.vote_average), genres: strings(array(m.genres).map((g) => object(g).name)) }
}
export const tmdbImdbId = (m: unknown): string | undefined => imdbId(object(object(m).external_ids).imdb_id) ?? imdbId(object(m).imdb_id)

export function tmdbDetail(value: unknown, type: MediaType, seasons: unknown[]): MetaDetail | null {
  const preview = tmdbPreview(value, type)
  if (!preview) return null
  const m = object(value)
  const id = tmdbImdbId(m) ?? preview.id
  return {
    ...preview, id, description: text(m.overview) ?? '', released: text(m.release_date) ?? text(m.first_air_date),
    runtimeMin: positive(m.runtime) ?? array(m.episode_run_time).map(positive).find(present),
    cast: strings(array(object(m.credits).cast).slice(0, 15).map((member) => object(member).name)),
    logo: tmdbImage(object(array(object(m.images).logos)[0]).file_path, 'original'),
    videos: type === 'series' ? seasons.flatMap((s) => array(object(s).episodes)).flatMap((raw): Episode[] => {
      const e = object(raw), season = number(e.season_number), episode = number(e.episode_number)
      return season === undefined || episode === undefined ? [] : [{
        id: `${id}:${season}:${episode}`, season, episode, title: text(e.name) ?? '', overview: text(e.overview),
        thumbnail: tmdbImage(e.still_path, 'w780'), released: text(e.air_date), runtimeMin: positive(e.runtime)
      }]
    }) : undefined
  }
}

const missing = (value: unknown): boolean => value == null || value === '' || (Array.isArray(value) && !value.length)
function fill<T extends object>(preferred: T, fallback: T): T {
  const out = { ...preferred }
  for (const key of Object.keys(fallback) as (keyof T)[]) {
    if (missing(out[key])) out[key] = fallback[key]
  }
  return out
}

export const episodeKey = (episode: Episode): string => `${episode.season}:${episode.episode}`
export const episodeOrder = (a: Episode, b: Episode): number => a.season - b.season || a.episode - b.episode
export function mergeDetails(details: MetaDetail[]): MetaDetail | null {
  if (!details.length) return null
  const episodes = new Map<string, Episode>()
  for (const detail of details) {
    for (const episode of detail.videos ?? []) {
      const key = episodeKey(episode), preferred = episodes.get(key)
      const combined = preferred ? fill(preferred, episode) : episode
      // A TMDB-only synthetic video id is not playable when an addon supplies its own id.
      episodes.set(key, preferred?.id.startsWith('tmdb:') && !episode.id.startsWith('tmdb:') ? { ...combined, id: episode.id } : combined)
    }
  }
  const detail = details.reduce(fill)
  return { ...detail, id: details.find((m) => imdbId(m.id))?.id ?? detail.id, videos: detail.type === 'series' ? [...episodes.values()].sort(episodeOrder).map((e) => ({ ...e, title: e.title || `Episodio ${e.episode}` })) : undefined }
}

export function pageOf(rawItems: MetaPreview[], skip: number, canPage: boolean, seen: ReadonlySet<string>, rawCount = rawItems.length): CatalogPage {
  const ids = new Set(seen)
  const items = rawItems.filter((item) => {
    if (ids.has(item.id)) return false
    ids.add(item.id)
    return true
  })
  return { items, hasMore: canPage && items.length > 0, nextSkip: skip + rawCount }
}
