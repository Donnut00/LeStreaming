import type { MediaType, MetaDetail, MetaPreview, PersonMatch } from '@shared/types'
import { fetchJson, type FetchJsonTransport } from '../client'
import { mapLimited, timedLru } from '../../meta/async'
import { array, imdbId, number, object, present, text, tmdbDetail, tmdbImage, tmdbImdbId, tmdbPreview } from '../../meta/domain'
import {
  MAX_PERSON_CREDITS,
  MAX_PERSON_MATCHES,
  PERSON_SEARCH_TIMEOUT_MS,
  PERSON_SIMILARITY_THRESHOLD,
  personNameSimilarity,
  personQueryVariants
} from '../../meta/personSimilarity'

const media = (type: MediaType): 'movie' | 'tv' => type === 'movie' ? 'movie' : 'tv'
export function createTmdb(key: () => string | null, request: FetchJsonTransport) {
  const cached = timedLru<string, Record<string, unknown>>(768)
  const get = async (path: string, params: Record<string, string> = {}, timeoutMs?: number): Promise<Record<string, unknown>> => {
    const apiKey = key()
    if (!apiKey) return {}
    const url = new URL(`https://api.themoviedb.org/3${path}`)
    url.search = new URLSearchParams({ language: 'it-IT', region: 'IT', ...params }).toString()
    const cacheKey = `${apiKey}\0${url.href}`
    // A v4 Read Access Token is a JWT and goes in a Bearer header; a v3 key goes in the query string.
    const bearer = apiKey.startsWith('eyJ')
    if (!bearer) url.searchParams.set('api_key', apiKey)
    const headers = bearer ? { Authorization: `Bearer ${apiKey}` } : undefined
    return cached(cacheKey, async () => object(await fetchJson(request, url.href, 'TMDB', timeoutMs, headers)))
  }
  const genres = async (type: MediaType): Promise<{ id: number; name: string }[]> =>
    array((await get(`/genre/${media(type)}/list`)).genres).flatMap((raw) => {
      const g = object(raw), id = number(g.id), name = text(g.name)
      return id !== undefined && name ? [{ id, name }] : []
    })
  const details = (type: MediaType, id: number): Promise<Record<string, unknown>> =>
    get(`/${media(type)}/${id}`, { append_to_response: 'external_ids,credits,images', include_image_language: 'it,null,en' })
  return {
    available: () => Boolean(key()),
    genres,
    async catalog(type: MediaType, catalog: string, skip: number, genre?: string) {
      const page = Math.floor(skip / 20) + 1
      const params: Record<string, string> = { page: String(page) }
      let path: string
      switch (catalog) {
        case 'trending': path = `/trending/${media(type)}/week`; break
        case 'popular': case 'top_rated': path = `/${media(type)}/${catalog}`; break
        case 'genre': {
          const selected = (await genres(type)).find((g) => g.name === genre)
          if (!selected) return { items: [], count: 0, hasNext: false }
          path = `/discover/${media(type)}`
          params.with_genres = String(selected.id)
          break
        }
        default: return { items: [], count: 0, hasNext: false }
      }
      const response = await get(path, params)
      const results = array(response.results)
      const hasNext = page < (number(response.total_pages) ?? Infinity) && page < 500
      // TMDB pages hold 20 items: a short page must still advance skip by a whole page.
      return { items: results.map((item) => tmdbPreview(item, type)).filter(present), count: hasNext ? 20 : results.length, hasNext }
    },
    async find(type: MediaType, id: string): Promise<number | null> {
      if (!imdbId(id)) return null
      const response = await get(`/find/${id}`, { external_source: 'imdb_id' })
      return number(object(array(response[`${media(type)}_results`])[0]).id) ?? null
    },
    async imdb(type: MediaType, id: number): Promise<string | null> {
      return tmdbImdbId(await get(`/${media(type)}/${id}/external_ids`)) ?? null
    },
    async artwork(type: MediaType, id: number): Promise<MetaPreview | null> {
      return tmdbPreview(await details(type, id), type)
    },
    async detail(type: MediaType, id: number): Promise<MetaDetail | null> {
      const m = await details(type, id)
      const seasonNumbers = new Set(array(m.seasons).map((s) => number(object(s).season_number)).filter(present))
      const seasons = type === 'series' ? await mapLimited([...seasonNumbers], (s) => get(`/tv/${id}/season/${s}`).catch(() => ({}))) : []
      return tmdbDetail(m, type, seasons)
    },
    async search(query: string): Promise<MetaPreview[]> {
      const response = await get('/search/multi', { query, include_adult: 'false' })
      return array(response.results).flatMap((raw) => {
        const type = object(raw).media_type
        const item = type === 'movie' || type === 'tv' ? tmdbPreview(raw, type === 'tv' ? 'series' : 'movie') : null
        return item ? [item] : []
      })
    },
    async searchPeople(query: string): Promise<PersonMatch[]> {
      if (!key()) return []
      const variants = personQueryVariants(query)
      if (!variants.length) return []
      const pages = await Promise.all(
        variants.map((q) => get('/search/person', { query: q, include_adult: 'false' }, PERSON_SEARCH_TIMEOUT_MS).catch(() => ({} as Record<string, unknown>)))
      )
      const byId = new Map<number, { id: number; name: string; photo?: string; acting: boolean; popularity: number; similarity: number }>()
      for (const page of pages) {
        for (const raw of array(page.results)) {
          const p = object(raw)
          const id = number(p.id), name = text(p.name)
          if (id === undefined || !name) continue
          const similarity = personNameSimilarity(query, name)
          if (similarity < PERSON_SIMILARITY_THRESHOLD) continue
          const prev = byId.get(id)
          const acting = text(p.known_for_department) === 'Acting'
          const popularity = number(p.popularity) ?? 0
          if (!prev || similarity > prev.similarity) {
            byId.set(id, { id, name, photo: tmdbImage(p.profile_path, 'w342'), acting, popularity, similarity })
          }
        }
      }
      const top = [...byId.values()]
        .sort((a, b) => Number(b.acting) - Number(a.acting) || b.similarity - a.similarity || b.popularity - a.popularity)
        .slice(0, MAX_PERSON_MATCHES)
      return Promise.all(top.map(async (person): Promise<PersonMatch> => {
        const credits = await get(`/person/${person.id}/combined_credits`, {}, PERSON_SEARCH_TIMEOUT_MS).catch(() => ({} as Record<string, unknown>))
        const sortedCast = array(credits.cast)
          .map((raw) => ({ raw: object(raw), pop: number(object(raw).popularity) ?? 0 }))
          .sort((a, b) => b.pop - a.pop)
        const deduped = new Map<string, MetaPreview>()
        for (const { raw } of sortedCast) {
          const mt = raw.media_type
          if (mt !== 'movie' && mt !== 'tv') continue
          const preview = tmdbPreview(raw, mt === 'tv' ? 'series' : 'movie')
          if (!preview) continue
          const k = `${preview.type}:${preview.id}`
          if (!deduped.has(k)) deduped.set(k, preview)
          if (deduped.size >= MAX_PERSON_CREDITS) break
        }
        const items = [...deduped.values()]
        return {
          id: String(person.id),
          name: person.name,
          ...(person.photo ? { photo: person.photo } : {}),
          similarity: person.similarity,
          movies: items.filter((m) => m.type === 'movie'),
          series: items.filter((m) => m.type === 'series')
        }
      }))
    }
  }
}
