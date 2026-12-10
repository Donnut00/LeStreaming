import { expect, test } from 'vitest'
import { computeOsHash } from './oshash'
import { normalizeSubtitleLanguage, subtitleScore } from './find'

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
