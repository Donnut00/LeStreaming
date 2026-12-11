import { expect, test } from 'vitest'
import { DEFAULT_SETTINGS, type SecretKey } from '@shared/types'
import { createTrakt } from './index'

test.each([false, true])('enforces device polling, refreshes and logs out (legacy host: %s)', async (legacyHost) => {
  const values = new Map<SecretKey, string>()
  let now = 1_000
  let polls = 0
  const posted: unknown[] = []
  const trakt = createTrakt({ now: () => now, settings: { get: () => ({ ...DEFAULT_SETTINGS, keys: { traktClientId: 'test-client' } }) }, secrets: { get: (key) => values.get(key) ?? null, set: async (key, value) => { values.set(key, value); return { exists: true, masked: null } }, has: () => ({ exists: false, masked: null }), clear: async (key) => { values.delete(key) }, flush: async () => {} }, meta: { resolveImdbId: async () => 'tt123' }, fetcher: async (input, init) => {
    const request = new Request(input, init)
    const url = new URL(request.url)
    const path = url.pathname
    if (path === '/oauth/device/code' && legacyHost && url.hostname === 'auth.trakt.tv') throw new Error('DNS unavailable')
    if (path.startsWith('/oauth/')) expect(url.hostname).toBe(legacyHost ? 'api.trakt.tv' : 'auth.trakt.tv')
    if (path === '/oauth/device/code') return Response.json({ device_code: 'abc', user_code: 'ABCD', verification_url: 'https://trakt.tv/activate', expires_in: 30, interval: 2 })
    if (path === '/oauth/device/token' && ++polls === 1) return new Response(null, { status: 400 })
    if (path === '/oauth/device/token') return Response.json({ access_token: 'access', refresh_token: 'refresh', expires_in: 2 })
    if (path === '/oauth/token') return Response.json({ access_token: 'renewed', refresh_token: 'new-refresh', expires_in: 20 })
    if (path === '/users/settings') return Response.json({ user: { username: 'test' } })
    posted.push({ path, payload: await request.json(), authorization: request.headers.get('authorization') })
    return new Response(null, { status: 201 })
  } })
  const code = await trakt.start()
  expect(code).toMatchObject({ deviceCode: 'abc', interval: 2 })
  expect(await trakt.poll('abc')).toEqual({ status: 'pending' })
  expect(polls).toBe(0)
  now += 2_000
  expect(await trakt.poll('abc')).toEqual({ status: 'pending' })
  now += 2_000
  expect(await trakt.poll('abc')).toEqual({ status: 'authorized', username: 'test' })
  now += 3_000
  const request = { metaId: 'tt123', type: 'series' as const, videoId: 'tt123:2:3', title: 'Test', stream: { addonName: 'Test', title: 'Test', resolution: '1080p' as const, hdr: null, remux: false, languages: [], cached: true, url: 'https://example.test/video' } }
  await trakt.scrobble('stop', request, 92)
  expect(posted).toEqual([{ path: '/scrobble/stop', payload: { show: { ids: { imdb: 'tt123' } }, episode: { season: 2, number: 3 }, progress: 92 }, authorization: 'Bearer renewed' }])
  await trakt.logout()
  await trakt.scrobble('stop', request, 92)
  expect(values.size).toBe(0)
  expect(posted).toHaveLength(1)
})

function seeded(refreshStatus: number | 'network') {
  const values = new Map<SecretKey, string>([['trakt:accessToken', 'old'], ['trakt:refreshToken', 'r'], ['trakt:tokenExpiresAt', String(1_030_000)]])
  let refreshes = 0
  const trakt = createTrakt({ now: () => 1_000_000, settings: { get: () => ({ ...DEFAULT_SETTINGS, keys: { traktClientId: 'test-client' } }) }, secrets: { get: (key) => values.get(key) ?? null, set: async (key, value) => { values.set(key, value); return { exists: true, masked: null } }, has: () => ({ exists: false, masked: null }), clear: async (key) => { values.delete(key) }, flush: async () => {} }, meta: { resolveImdbId: async () => null }, fetcher: async () => {
    refreshes++
    if (refreshStatus === 'network') throw new Error('offline')
    if (refreshStatus !== 200) return new Response(null, { status: refreshStatus })
    return Response.json({ access_token: 'renewed', refresh_token: 'r2', expires_in: 86_400 })
  } })
  return { trakt, values, refreshes: () => refreshes }
}

test('getAccessToken refreshes inside the 60s expiry margin (core#8)', async () => {
  const { trakt, values } = seeded(200)
  expect(await trakt.getAccessToken()).toBe('renewed')
  expect(values.get('trakt:refreshToken')).toBe('r2')
})

test('a revoked refresh token (400/401) clears the Trakt tokens (core#8)', async () => {
  const { trakt, values } = seeded(401)
  expect(await trakt.getAccessToken()).toBeNull()
  expect([...values.keys()]).toEqual([])
})

test('a network failure during refresh keeps the tokens (core#8)', async () => {
  const { trakt, values } = seeded('network')
  await expect(trakt.getAccessToken()).rejects.toThrow()
  expect(values.get('trakt:refreshToken')).toBe('r')
})
