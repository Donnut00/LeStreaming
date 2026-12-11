import type { LeApi } from '@shared/ipc'
import type { SkipSegment, SkipSegments } from '@shared/types'
import { record } from '../streams/labels'
import { createJsonStore, type JsonStore } from '../store/jsonStore'

const kinds = ['intro', 'recap', 'credits'] as const
const ttl = 7 * 24 * 60 * 60 * 1000

function parseSegment(raw: unknown, duration?: number): SkipSegment | undefined {
  const value = record(raw)
  if (!value) return
  const time = (part: 'start' | 'end', fallback?: number): number | undefined => {
    const ms = value[`${part}_ms`]
    const sec = value[`${part}_sec`]
    if (typeof ms === 'number') return ms / 1_000
    if (typeof sec === 'number') return sec
    return ms === null || sec === null ? fallback : undefined
  }
  const startSec = time('start', 0)
  const end = time('end', duration)
  if (startSec === undefined || end === undefined) return
  const endSec = duration ? Math.min(duration, end) : end
  if (Number.isFinite(startSec) && Number.isFinite(endSec) && startSec >= 0 && endSec > startSec) return { startSec, endSec }
  return undefined
}

export type SkipIntroCache = Record<string, { expires: number; segments: SkipSegments }>

export function createSkipIntroGetter(storeOrPath: string | JsonStore<SkipIntroCache>, fetcher: typeof fetch = fetch): LeApi['skipIntroGet'] {
  const store = typeof storeOrPath === 'string'
    ? createJsonStore<SkipIntroCache>({ filePath: storeOrPath, schemaVersion: 1, defaults: {} })
    : storeOrPath
  /** `null` = the request failed (so the combined answer is incomplete); `{}` = answered with nothing usable. */
  const get = async (url: URL): Promise<Record<string, unknown> | null> => {
    try {
      const response = await fetcher(url, { signal: AbortSignal.timeout(4_000) })
      return response.ok ? record(await response.json()) ?? {} : null
    } catch { return null }
  }
  return async (params) => {
    try {
      const { season, episode, imdbId, tmdbId, durationSec } = params
      const imdb = imdbId && /^tt\d+$/.test(imdbId) ? imdbId : undefined
      if (!imdb && !(tmdbId && Number.isSafeInteger(tmdbId) && tmdbId > 0)) return {}
      const duration = durationSec && Number.isFinite(durationSec) && durationSec > 0 ? durationSec : undefined
      const url = new URL('https://api.theintrodb.org/v4/media')
      if (tmdbId) url.searchParams.set('tmdb_id', String(tmdbId))
      else if (imdb) url.searchParams.set('imdb_id', imdb)
      const coordinates: Record<string, string> = season !== undefined && episode !== undefined ? { season: String(season), episode: String(episode) } : {}
      for (const [key, val] of Object.entries(coordinates)) url.searchParams.set(key, val)
      if (duration) url.searchParams.set('duration_ms', String(Math.round(duration * 1_000)))
      const key = `${url.search}|${imdb ?? ''}`
      const cached = store.get()[key]
      if (cached?.expires > Date.now()) return cached.segments
      const fallback = new URL('https://api.introdb.app/segments')
      fallback.search = new URLSearchParams({ imdb_id: imdb ?? '', ...coordinates, ...(season === undefined ? { is_movie: 'true' } : {}) }).toString()
      // Both databases are queried in parallel and merged per kind (TheIntroDB wins); IntroDB needs an IMDb id.
      const [primary, secondary] = await Promise.all([get(url), imdb ? get(fallback) : Promise.resolve({} as Record<string, unknown>)])
      const segments: SkipSegments = {}
      for (const kind of kinds) {
        const options = primary?.[kind]
        const match = (Array.isArray(options) ? options : [options]).map((value) => parseSegment(value, duration)).find(Boolean)
        if (match) segments[kind] = match
      }
      for (const kind of kinds) {
        const match = parseSegment(secondary?.[kind === 'credits' ? 'outro' : kind], duration)
        if (!segments[kind] && match) segments[kind] = match
      }
      // A partial answer (one source failed) is returned but never cached, so the next request retries.
      if (Object.keys(segments).length && primary && secondary) {
        const now = Date.now()
        store.update((current) => ({ ...Object.fromEntries(Object.entries(current).filter(([, entry]) => entry.expires > now)), [key]: { segments, expires: now + ttl } }))
        await store.flush().catch(() => undefined)
      }
      return segments
    } catch { return {} }
  }
}
