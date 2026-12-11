import type { MediaType, MetaPreview } from '@shared/types'
import { fetchJson, type FetchJsonTransport } from '../client'
import { mapLimited } from '../../meta/async'
import { array, imdbId, number, object, present, text, tmdbKey } from '../../meta/domain'

interface TraktDeps {
  clientId(): string | undefined
  accessToken(): string | null
  /** Returns a non-expired token (refreshing it when needed); falls back to accessToken(). */
  freshToken?(): Promise<string | null>
  request: FetchJsonTransport
  artwork(type: MediaType, imdb?: string, tmdb?: number): Promise<MetaPreview | null>
}

export function createTrakt(deps: TraktDeps) {
  const needsToken = (catalog: string): boolean => catalog === 'watchlist' || catalog === 'recommendations'
  return {
    available: (catalog: string) => Boolean(deps.clientId() && (!needsToken(catalog) || deps.accessToken())),
    async catalog(type: MediaType, catalog: string, skip: number) {
      const clientId = deps.clientId()
      const token = needsToken(catalog) ? await (deps.freshToken ? deps.freshToken() : deps.accessToken()) : null
      if (!clientId || (needsToken(catalog) && !token)) return { items: [], count: 0, hasNext: false }
      const kind = type === 'movie' ? 'movie' : 'show'
      const path = catalog === 'watchlist' ? `/users/me/watchlist/${kind}s/rank` : catalog === 'recommendations' ? `/recommendations/${kind}s` : `/${kind}s/${catalog}`
      const page = Math.floor(skip / 20) + 1
      const params = new URLSearchParams({ limit: '20' })
      if (catalog !== 'recommendations') params.set('page', String(page))
      const results = array(await fetchJson(deps.request, `https://api.trakt.tv${path}?${params}`, 'Trakt', undefined, {
        'trakt-api-version': '2', 'trakt-api-key': clientId, ...(token ? { Authorization: `Bearer ${token}` } : {})
      }))
      const items = (await mapLimited(results, async (raw): Promise<MetaPreview | null> => {
        const wrapper = object(raw), item = object(wrapper[kind] ?? raw), ids = object(item.ids)
        const imdb = imdbId(ids.imdb), tmdb = number(ids.tmdb), name = text(item.title)
        const id = imdb ?? (tmdb ? tmdbKey(type, tmdb) : null)
        if (!id || !name) return null
        const art = await deps.artwork(type, imdb, tmdb).catch(() => null)
        return { id, type, name: art?.name ?? name, year: number(item.year) ?? art?.year, poster: art?.poster, background: art?.background }
      })).filter(present)
      return { items, count: results.length, hasNext: catalog !== 'recommendations' && results.length === 20 }
    }
  }
}
