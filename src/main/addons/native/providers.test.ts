import { expect, it, vi } from 'vitest'
import { createTmdb } from './tmdb'
import { createTrakt } from './trakt'

it('localizes TMDB calls and fetches each listed season, including specials', async () => {
  const request = vi.fn(async (input: string) => {
    const path = new URL(input).pathname
    if (path === '/3/tv/9') return Response.json({ id: 9, name: 'Serie', seasons: [{ season_number: 0 }, { season_number: 1 }], external_ids: { imdb_id: 'tt9' } })
    const season = Number(path.split('/').at(-1))
    return Response.json({ episodes: [{ name: 'Prima', season_number: season, episode_number: 1 }] })
  })
  const tmdb = createTmdb(() => 'test-key', request)
  const detail = await tmdb.detail('series', 9)
  expect(detail?.videos?.map((e) => e.id)).toEqual(['tt9:0:1', 'tt9:1:1'])
  const urls = request.mock.calls.map(([url]) => new URL(url))
  expect(urls.map((url) => url.pathname)).toEqual(['/3/tv/9', '/3/tv/9/season/0', '/3/tv/9/season/1'])
  for (const { searchParams } of urls) {
    expect(searchParams.get('language')).toBe('it-IT')
    expect(searchParams.get('region')).toBe('IT')
  }
  expect(urls[0].searchParams.get('append_to_response')).toBe('external_ids,credits,images')
})

it('only sends Trakt bearer credentials to private catalog endpoints', async () => {
  const request = vi.fn(async (_input: string, _init?: RequestInit) => Response.json([{ show: { title: 'Test', ids: { imdb: 'tt9', tmdb: 9 } } }]))
  let token: string | null = null
  const trakt = createTrakt({ clientId: () => 'client', accessToken: () => token, request, artwork: async () => ({ id: 'tt9', type: 'series', name: 'Test', poster: 'https://example.test/1.jpg' }) })
  expect(trakt.available('watchlist')).toBe(false)
  expect((await trakt.catalog('series', 'watchlist', 0)).items).toEqual([])
  expect(request).not.toHaveBeenCalled()
  token = 'secret'
  expect((await trakt.catalog('series', 'watchlist', 20)).items).toMatchObject([{ id: 'tt9', poster: 'https://example.test/1.jpg' }])
  await trakt.catalog('series', 'trending', 0)
  expect(request.mock.calls[0][0]).toBe('https://api.trakt.tv/users/me/watchlist/shows/rank?limit=20&page=2')
  expect(request.mock.calls[0][1]?.headers).toEqual({ 'trakt-api-version': '2', 'trakt-api-key': 'client', Authorization: 'Bearer secret' })
  expect(request.mock.calls[1][1]?.headers).toEqual({ 'trakt-api-version': '2', 'trakt-api-key': 'client' })
})

it('sends a TMDB v4 Read Access Token as a Bearer header and a v3 key as api_key (core#13)', async () => {
  const request = vi.fn(async (_input: string, _init?: RequestInit) => Response.json({ results: [], total_pages: 1 }))
  let key = 'eyJhbGciOiJIUzI1NiJ9.payload.signature'
  const tmdb = createTmdb(() => key, request)
  await tmdb.catalog('movie', 'popular', 0)
  expect(new URL(request.mock.calls[0][0]).searchParams.has('api_key')).toBe(false)
  expect(request.mock.calls[0][1]?.headers).toMatchObject({ Authorization: `Bearer ${key}` })
  key = '0123456789abcdef0123456789abcdef'
  await tmdb.catalog('movie', 'popular', 0)
  expect(new URL(request.mock.calls[1][0]).searchParams.get('api_key')).toBe(key)
  expect(JSON.stringify(request.mock.calls[1][1]?.headers ?? {})).not.toContain('Bearer')
})

it('TMDB paging advances by a fixed page size even on short pages (core#18)', async () => {
  const results = Array.from({ length: 19 }, (_, i) => ({ id: i + 1, title: `m${i}`, release_date: '2020-01-01' }))
  const tmdb = createTmdb(() => 'k', async () => Response.json({ results, total_pages: 5 }))
  expect(await tmdb.catalog('movie', 'popular', 0)).toMatchObject({ count: 20, hasNext: true })
})

it('Trakt recommendations path has no trailing slash (core#18)', async () => {
  const request = vi.fn(async (_input: string, _init?: RequestInit) => Response.json([]))
  const trakt = createTrakt({ clientId: () => 'client', accessToken: () => 'secret', request, artwork: async () => null })
  await trakt.catalog('movie', 'recommendations', 0)
  expect(new URL(request.mock.calls[0][0]).pathname).toBe('/recommendations/movies')
})

it('Trakt catalogs use a refreshed token when a fresh-token provider is given (core#8)', async () => {
  const request = vi.fn(async (_input: string, _init?: RequestInit) => Response.json([]))
  const trakt = createTrakt({ clientId: () => 'client', accessToken: () => 'stale', freshToken: async () => 'renewed', request, artwork: async () => null })
  await trakt.catalog('movie', 'watchlist', 0)
  expect(request.mock.calls[0][1]?.headers).toMatchObject({ Authorization: 'Bearer renewed' })
})

it('searchPeople queries TMDB with typo fallbacks, scores similarity, prioritizes Acting, and maps credits', async () => {
  const request = vi.fn(async (input: string) => {
    const url = new URL(input)
    const q = url.searchParams.get('query')
    if (url.pathname === '/3/search/person') {
      if (q === 'Leonardo') {
        return Response.json({
          results: [
            { id: 6193, name: 'Leonardo DiCaprio', known_for_department: 'Acting', profile_path: '/leo.jpg', popularity: 90 },
            { id: 9999, name: 'Leonardo Da Vinci', known_for_department: 'Directing', profile_path: null, popularity: 50 }
          ]
        })
      }
      return Response.json({ results: [] })
    }
    if (url.pathname === '/3/person/6193/combined_credits') {
      return Response.json({
        cast: [
          { id: 27205, media_type: 'movie', title: 'Inception', poster_path: '/inc.jpg', release_date: '2010-07-16', vote_average: 8.4, popularity: 120 },
          { id: 27205, media_type: 'movie', title: 'Inception', poster_path: '/inc.jpg', release_date: '2010-07-16', vote_average: 8.4, popularity: 80 },
          { id: 100, media_type: 'tv', name: 'TV Show', poster_path: '/tv.jpg', first_air_date: '2020-01-01', vote_average: 7.5, popularity: 200 }
        ]
      })
    }
    return Response.json({})
  })
  const noKey = createTmdb(() => null, request)
  expect(await noKey.searchPeople('Leonardo Di Capri')).toEqual([])

  const tmdb = createTmdb(() => 'test-key', request)
  const people = await tmdb.searchPeople('Leonardo Di Capri')
  expect(people).toHaveLength(1)
  expect(people[0]).toMatchObject({
    id: '6193',
    name: 'Leonardo DiCaprio',
    photo: 'https://image.tmdb.org/t/p/w342/leo.jpg'
  })
  expect(people[0].similarity).toBeGreaterThanOrEqual(0.75)
  expect(people[0].movies).toEqual([
    expect.objectContaining({ id: 'tmdb:movie:27205', name: 'Inception', poster: 'https://image.tmdb.org/t/p/w342/inc.jpg', year: 2010 })
  ])
  expect(people[0].series).toEqual([
    expect.objectContaining({ id: 'tmdb:series:100', name: 'TV Show', poster: 'https://image.tmdb.org/t/p/w342/tv.jpg', year: 2020 })
  ])
  const personSearchCalls = request.mock.calls.filter(([u]) => new URL(u).pathname === '/3/search/person')
  expect(personSearchCalls.length).toBeLessThanOrEqual(4)
  for (const [u] of personSearchCalls) {
    expect(new URL(u).searchParams.get('language')).toBe('it-IT')
  }
})
