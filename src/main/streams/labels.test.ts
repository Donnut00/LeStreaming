import { expect, test } from 'vitest'
import { DEFAULT_SETTINGS, type StreamCandidate } from '@shared/types'
import { parseStream, rankStreams } from './labels'

test('parses a cached Torrentio remux, preserving protocol hints', () => {
  const stream = parseStream({ name: '[AD+] Torrentio\n4k', title: 'Movie.2160p.DoVi.REMUX.HEVC.ITA.ENG.Atmos\n💾 52.3 GB', url: 'https://example.test/video', behaviorHints: { filename: 'Movie.mkv', videoSize: 123, videoHash: 'abcdef1234567890', bingeGroup: 'x', proxyHeaders: { request: { Cookie: 'sample' } } } }, 'Torrentio')
  expect(stream).toMatchObject({ resolution: '2160p', hdr: 'DV', remux: true, codec: 'HEVC', audio: 'Atmos', languages: ['ita', 'eng'], cached: true, sizeBytes: Math.round(52.3 * 1024 ** 3), filename: 'Movie.mkv', videoSize: 123, videoHash: 'abcdef1234567890', bingeGroup: 'x', proxyHeaders: { request: { Cookie: 'sample' } } })
})

test('generative label property: quality aliases and flag order survive presentation changes', () => {
  for (const [resolution, labels] of Object.entries({ '2160p': ['4K', 'UHD', '2160p'], '1080p': ['1080p'], '720p': ['720p'] })) {
    for (const label of labels) for (const sep of ['.', ' ', '\n', ' | ']) for (const cache of ['⚡', 'cached', '[AD+]']) {
      expect(parseStream({ name: [cache, label.toLowerCase(), '🇮🇹🇬🇧'].join(sep), description: '💾 825 MB', url: 'http://example.test/video' }, 'AIOStreams')).toMatchObject({ resolution, languages: ['ita', 'eng'], cached: true, sizeBytes: 865075200 })
    }
  }
})

test('does not classify download or uncached links as cached, or permit P2P', () => {
  for (const name of ['[AD download] ⚡', 'uncached', 'not cached']) expect(parseStream({ name, url: 'https://example.test/link' }, 'Addon')?.cached).toBe(false)
  for (const url of [undefined, 'magnet:?xt=a', '//example.test/v', 'ftp://example.test/v']) expect(parseStream({ name: 'Error 1080p', url, infoHash: 'a' }, 'Addon')).toBeNull()
})

test('caps resolution, orders by cache/language/SDR/resolution/remux/size and dedupes releases', () => {
  const sample: StreamCandidate = { addonName: 'Test', title: 'Test', url: 'https://example.test/video', resolution: '1080p', hdr: null, remux: false, cached: true, languages: ['ita'], sizeBytes: 100 }
  const c = (title: string, patch: Partial<StreamCandidate> = {}): StreamCandidate => ({ ...sample, title, ...patch })
  const streams = [c('uncached', { cached: false }), c('english', { languages: ['eng'] }), c('hdr', { hdr: 'HDR' }), c('720p', { resolution: '720p' }), c('small', { remux: true }), c('large', { filename: 'Movie.mkv', sizeBytes: 200, remux: true }), c('duplicate', { filename: 'movie.MKV', sizeBytes: 200 }), c('4k', { resolution: '2160p' }), c('plain')]
  const settings = { ...DEFAULT_SETTINGS, player: { ...DEFAULT_SETTINGS.player, hdr: false, maxQuality: '1080p' as const } }
  expect(rankStreams(streams, settings).map((stream) => stream.title)).toEqual(['large', 'small', 'plain', '720p', 'hdr', 'english', 'uncached'])
})
