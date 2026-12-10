import type { MediaType, MetaDetail, MetaPreview } from '@shared/types'
import { fetchJson, type FetchJsonTransport } from '../client'
import { mapLimited, timedLru } from '../../meta/async'
import { array, imdbId, number, object, present, text, tmdbDetail, tmdbImdbId, tmdbPreview } from '../../meta/domain'

const media = (type: MediaType): 'movie' | 'tv' => type === 'movie' ? 'movie' : 'tv'
export function createTmdb(key: () => string | null, request: FetchJsonTransport) {
  const cached = timedLru<string, Record<string, unknown>>(768)
  const get = async (path: string, params: Record<string, string> = {}): Promise<Record<string, unknown>> => {
    const apiKey = key()
    if (!apiKey) return {}
    const url = new URL(`https://api.themoviedb.org/3${path}`)
    url.search = new URLSearchParams({ language: 'it-IT', region: 'IT', ...params }).toString()
    const cacheKey = `${apiKey}\0${url.href}`
    // A v4 Read Access Token is a JWT and goes in a Bearer header; a v3 key goes in the query string.
    const bearer = apiKey.startsWith('eyJ')
    if (!bearer) url.searchParams.set('api_key', apiKey)
    const headers = bearer ? { Authorization: `Bearer ${apiKey}` } : undefined
    return cached(cacheKey, async () => object(await fetchJson(request, url.href, 'TMDB', undefined, headers)))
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
    }
  }
}
