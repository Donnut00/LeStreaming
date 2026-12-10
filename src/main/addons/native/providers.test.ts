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
