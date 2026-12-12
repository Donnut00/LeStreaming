import { expect, test } from 'vitest'
import { createSafeFetch } from '../http/safeFetch'
import { computeOsHash } from './oshash'
import { DEFAULT_SETTINGS } from '@shared/types'
import { createSubtitlesFinder, createSubtitlesTextFetcher, normalizeSubtitleLanguage, subtitleScore } from './find'

test('hashes the original bytes with a HEAD-to-range fallback', async () => {
  const bytes = Buffer.alloc(155_357)
  for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 13 + (i >>> 8)) % 256
  let reference = BigInt(bytes.length)
  for (const start of [0, bytes.length - 65536]) {
    for (let i = start; i < start + 65536; i += 8) reference += bytes.readBigUInt64LE(i)
  }
  const requests: string[] = []
  const result = await computeOsHash('https://example.test/file', async (_input, init) => {
    if (init?.method === 'HEAD') return new Response(null, { status: 405 })
    const range = new Headers(init?.headers).get('range')!
    requests.push(range)
    const [start, end] = range.slice(6).split('-').map(Number)
    return new Response(Uint8Array.from(bytes.subarray(start, end + 1)), { status: 206, headers: { 'Content-Range': `bytes ${start}-${end}/${bytes.length}` } })
  })
  expect(requests).toEqual(['bytes=0-0', 'bytes=0-65535', 'bytes=89821-155356'])
  expect(result).toEqual({ videoHash: (reference % (2n ** 64n)).toString(16).padStart(16, '0'), videoSize: bytes.length })
})

test('normalizes addon languages and prefers hash, exact filename, then release group', () => {
  expect(['it-IT', 'ENG', 'fre', 'pt_BR', 'unrecognized'].map(normalizeSubtitleLanguage)).toEqual(['ita', 'eng', 'fra', 'por', 'und'])
  const sub = { id: 's', url: 'https://example.test/sub', lang: 'ita' }
  const filename = 'Movie.2160p-SOMEGROUP.mkv'
  expect(subtitleScore({ ...sub, isHashMatch: true }, filename)).toBeGreaterThan(subtitleScore({ ...sub, filename: 'Movie.2160p-SomeGroup.srt' }, filename))
  expect(subtitleScore({ ...sub, filename: 'Movie.1080p-SomeGroup.srt' }, filename)).toBeGreaterThan(subtitleScore({ ...sub, filename: 'Movie-OTHER.srt' }, filename))
})

const addonStub = { id: 'os', manifestUrl: 'https://os.test/manifest.json', manifest: { id: 'os', version: '1', name: 'OpenSubtitles', types: ['movie'], resources: ['subtitles'], catalogs: [] }, enabled: true, order: 0, kind: 'stremio' as const, configurable: false }
const makeFinder = (subtitles: unknown[], preferredSubs = ['ita']) => createSubtitlesFinder({
  registry: { list: async () => [addonStub], listFor: async () => [addonStub], remove: async () => {}, installFromUrl: async () => addonStub },
  client: { fetchResource: async <T>() => ({ subtitles }) as T },
  meta: { resolveImdbId: async () => null, resolveTmdbId: async () => null, get: async () => { throw new Error('unused') } },
  settings: { get: () => ({ ...DEFAULT_SETTINGS, preferredSubs }) }
})

test('reads the real OpenSubtitles v3 fields: hash match via m=h, filename from subtitleFileName (core#1)', async () => {
  const payload = (id: string, m: string, subtitleFileName: string, lang = 'ita') => ({ id, url: `https://dl.test/${id}.srt`, lang, m, subtitleFileName, movieReleaseName: 'Movie.2160p-GRP', releaseGroup: 'GRP', fpsMilli: 23976, SubEncoding: 'UTF-8' })
  const find = makeFinder([payload('1', 'i', 'Other.srt'), payload('2', 'i', 'Movie.2160p-GRP.srt'), payload('3', 'h', 'x.srt'), payload('4', 'i', 'Movie.eng.srt', 'eng')])
  const result = await find({ type: 'movie', videoId: 'tt1', videoHash: '8e245d9679d31e12', filename: 'Movie.2160p-GRP.mkv' })
  expect(result.map((s) => s.id)).toEqual(['3', '2', '1', '4'])
  expect(result[0].isHashMatch).toBe(true)
  expect(result[1].filename).toBe('Movie.2160p-GRP.srt')
  const noHash = await find({ type: 'movie', videoId: 'tt1' })
  expect(noHash.every((s) => !s.isHashMatch)).toBe(true)
})

test('computeOsHash accepts Content-Encoding: identity, reuses the redirected URL and forwards headers (core#7)', async () => {
  const bytes = Buffer.alloc(200_000, 7)
  const hits: string[] = []
  const seenHeaders: Array<string | null> = []
  const redirected = (response: Response): Response => Object.defineProperty(response, 'url', { value: 'https://cdn.test/file' })
  const result = await computeOsHash('https://resolver.test/resolve', async (input, init) => {
    hits.push(String(input))
    seenHeaders.push(new Headers(init?.headers).get('user-agent'))
    if (init?.method === 'HEAD') return redirected(new Response(null, { status: 200, headers: { 'Content-Length': String(bytes.length), 'Content-Encoding': 'identity' } }))
    const [start, end] = new Headers(init?.headers).get('range')!.slice(6).split('-').map(Number)
    return redirected(new Response(Uint8Array.from(bytes.subarray(start, end + 1)), { status: 206, headers: { 'Content-Range': `bytes ${start}-${end}/${bytes.length}`, 'Content-Encoding': 'identity' } }))
  }, { 'User-Agent': 'UA-test' })
  expect(result.videoSize).toBe(bytes.length)
  expect(hits.filter((url) => url === 'https://resolver.test/resolve')).toHaveLength(1)
  expect(hits.filter((url) => url === 'https://cdn.test/file')).toHaveLength(2)
  expect(seenHeaders.every((value) => value === 'UA-test')).toBe(true)
})

test('computeOsHash strips dangerous proxy, auth and hop-by-hop headers (sec#1)', async () => {
  const bytes = Buffer.alloc(150_000, 3)
  let captured: Headers | undefined
  await computeOsHash(
    'https://cdn.test/video.mp4',
    async (_input, init) => {
      captured = new Headers(init?.headers)
      if (init?.method === 'HEAD') return new Response(null, { status: 200, headers: { 'Content-Length': String(bytes.length) } })
      const [start, end] = captured.get('range')!.slice(6).split('-').map(Number)
      return new Response(Uint8Array.from(bytes.subarray(start, end + 1)), { status: 206, headers: { 'Content-Range': `bytes ${start}-${end}/${bytes.length}` } })
    },
    {
      Host: 'admin.arsenale.uk',
      'CF-Connecting-IP': '1.2.3.4',
      'X-Forwarded-For': '1.2.3.4',
      Cookie: 'a=b',
      Authorization: 'Bearer steal',
      Connection: 'keep-alive',
      'User-Agent': 'SafeUA'
    }
  )
  expect(captured?.get('host')).toBeNull()
  expect(captured?.get('cf-connecting-ip')).toBeNull()
  expect(captured?.get('x-forwarded-for')).toBeNull()
  expect(captured?.get('cookie')).toBeNull()
  expect(captured?.get('authorization')).toBeNull()
  expect(captured?.get('connection')).toBeNull()
  expect(captured?.get('user-agent')).toBe('SafeUA')
})

test('subtitlesFetchText allows text/srt/vtt up to 2 MB and rejects wrong types, oversize bodies and SSRF targets', async () => {
  const fetchText = createSubtitlesTextFetcher({
    fetcher: createSafeFetch({
      allowPrivate: false,
      lookup: async () => [{ address: '93.184.216.34', family: 4 }],
      fetcher: async (input: string | URL | Request) => {
      const url = String(input)
      if (url === 'https://subs.test/ok.srt') {
        return new Response('1\n00:00:00,000 --> 00:00:01,000\nCiao', { headers: { 'Content-Type': 'application/x-subrip; charset=utf-8' } })
      }
      if (url === 'https://subs.test/ok.vtt') {
        return new Response('WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nCiao', { headers: { 'Content-Type': 'text/vtt' } })
      }
      if (url === 'https://subs.test/html') {
        return new Response('<html>bad</html>', { headers: { 'Content-Type': 'text/html' } })
      }
      if (url === 'https://subs.test/bin') {
        return new Response(new Uint8Array([1, 2, 3]), { headers: { 'Content-Type': 'application/octet-stream' } })
      }
      if (url === 'https://subs.test/sneaky-html') {
        return new Response('<!doctype html><html></html>', { headers: { 'Content-Type': 'text/plain' } })
      }
      if (url === 'https://subs.test/big-stream') {
        return new Response(new Uint8Array(2 * 1024 * 1024 + 1).fill(65), { headers: { 'Content-Type': 'text/plain' } })
      }
      if (url === 'https://subs.test/redir') {
        return new Response(null, { status: 302, headers: { location: 'http://127.0.0.1:4100/sub.srt' } })
      }
      return new Response(null, { status: 404 })
    }
    })
  })

  expect(await fetchText('https://subs.test/ok.srt')).toContain('Ciao')
  expect(await fetchText('https://subs.test/ok.vtt')).toContain('WEBVTT')
  await expect(fetchText('https://subs.test/html')).rejects.toThrow()
  await expect(fetchText('https://subs.test/bin')).rejects.toThrow()
  await expect(fetchText('https://subs.test/sneaky-html')).rejects.toThrow()
  await expect(fetchText('https://subs.test/big-stream')).rejects.toThrow()
  await expect(fetchText('https://subs.test/redir')).rejects.toThrow()
  await expect(fetchText('file:///etc/passwd')).rejects.toThrow()
  await expect(fetchText('http://127.0.0.1/sub.srt')).rejects.toThrow()
})
