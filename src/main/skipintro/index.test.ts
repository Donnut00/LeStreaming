import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { createSkipIntroGetter } from './index'

test('fills a missing intro from IntroDB and reuses the on-disk cache without network', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'skipintro-wp2-'))
  try {
    const path = join(dir, 'skipintro.json')
    const calls: string[] = []
    const get = createSkipIntroGetter(path, async (input) => {
      const url = new URL(String(input))
      calls.push(url.hostname)
      if (url.hostname === 'api.theintrodb.org') {
        expect(url.pathname).toBe('/v4/media')
        expect(url.searchParams.get('duration_ms')).toBe('120000')
        return Response.json({ credits: [{ start_ms: 105000, end_ms: null }] })
      }
      expect(url.searchParams.get('episode')).toBe('3')
      return Response.json({ intro: { start_ms: null, end_ms: 12000 }, recap: { start_ms: 12000, end_ms: 14000 }, outro: { start_ms: 100000, end_ms: null } })
    })
    const params = { imdbId: 'tt123', season: 1, episode: 3, durationSec: 120 }
    const expected = { intro: { startSec: 0, endSec: 12 }, recap: { startSec: 12, endSec: 14 }, credits: { startSec: 105, endSec: 120 } }
    expect(await get(params)).toEqual(expected)
    expect(calls).toEqual(['api.theintrodb.org', 'api.introdb.app'])
    const cacheOnly = createSkipIntroGetter(path, async () => { throw new Error('offline') })
    expect(await cacheOnly(params)).toEqual(expected)
    expect(await cacheOnly({ ...params, episode: 4 })).toEqual({})
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('merges TheIntroDB and IntroDB per kind, with TheIntroDB winning (N06)', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'skipintro-wp2-'))
  try {
    const calls: string[] = []
    const get = createSkipIntroGetter(join(dir, 'skipintro.json'), async (input) => {
      const host = new URL(String(input)).hostname
      calls.push(host)
      if (host === 'api.theintrodb.org') return Response.json({ intro: [{ start_ms: 1000, end_ms: 12000 }] })
      return Response.json({ intro: { start_ms: 2000, end_ms: 9000 }, outro: { start_ms: 100000, end_ms: null } })
    })
    expect(await get({ imdbId: 'tt123', season: 1, episode: 3, durationSec: 120 })).toEqual({ intro: { startSec: 1, endSec: 12 }, credits: { startSec: 100, endSec: 120 } })
    expect(calls.sort()).toEqual(['api.introdb.app', 'api.theintrodb.org'])
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('does not cache a partial answer when one source fails (N06)', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'skipintro-wp2-'))
  try {
    let introDbDown = true
    let calls = 0
    const get = createSkipIntroGetter(join(dir, 'skipintro.json'), async (input) => {
      calls++
      if (new URL(String(input)).hostname === 'api.introdb.app') return introDbDown ? new Response(null, { status: 503 }) : Response.json({ outro: { start_ms: 100000, end_ms: null } })
      return Response.json({ intro: [{ start_ms: 1000, end_ms: 12000 }] })
    })
    const params = { imdbId: 'tt123', season: 1, episode: 3, durationSec: 120 }
    expect(await get(params)).toEqual({ intro: { startSec: 1, endSec: 12 } })
    introDbDown = false
    expect(await get(params)).toMatchObject({ intro: { startSec: 1, endSec: 12 }, credits: { startSec: 100, endSec: 120 } })
    expect(calls).toBe(4)
  } finally { await rm(dir, { recursive: true, force: true }) }
})
