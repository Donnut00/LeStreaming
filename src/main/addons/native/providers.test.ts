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
