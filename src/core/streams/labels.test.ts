import { expect, test } from 'vitest'
import { DEFAULT_SETTINGS, type StreamCandidate } from '@shared/types'
import { extractPublisher, normalizePublisher, parseStream, rankStreams } from './labels'

test('extracts release publishers without treating technical tags as groups', () => {
  for (const group of ['NTb', 'FLUX', 'iDN_CreW', 'MIRCrew']) expect(extractPublisher(`Movie.1080p-${group}[TGx].mkv`)).toBe(group)
  expect(extractPublisher('[SubsPlease] Anime [1080p] [A1B2C3D4].mkv')).toBe('SubsPlease')
  expect(extractPublisher('[Erai-raws] Anime [1080p].mkv')).toBe('Erai-raws')
  expect(extractPublisher('Movie.1080p[MIRCrew].mkv')).toBe('MIRCrew')
  expect(extractPublisher('Movie.1080p-Pahe.in.mkv')).toBe('Pahe')
  for (const filename of ['Spider-Man.No.Way.Home.2021.mkv', 'Movie.2021.1080p.x264.DTS-HD.MA.mkv', 'Movie.2020.WEB-DLRip.mkv']) expect(extractPublisher(filename)).toBeUndefined()
  for (const tag of ['WEB-DL', 'H-264', 'DTS-HD', '10-bit', 'Movie-2024', 'Movie-NOGRP']) expect(extractPublisher(`${tag}.mkv`)).toBeUndefined()
  expect(extractPublisher(undefined, '👤 20\n💾 1 GB\nMovie.1080p-FLUX\n⚙️ HEVC')).toBe('FLUX')
  expect(normalizePublisher(' FLUX ')).toBe('flux')
  expect(normalizePublisher('  ')).toBeUndefined()
})

test('parses compression, source and explicit bitrate', () => {
  const parse = (description: string) => parseStream({ description, url: 'https://example.test/v' }, 'A')!
  for (const [label, codec] of [['AV1', 'AV1'], ['HEVC 10-bit', 'HEVC'], ['VP9', 'VP9'], ['H-264', 'AVC'], ['XviD', 'XviD'], ['VC-1', 'VC-1'], ['MPEG-2', 'MPEG-2']]) expect(parse(label).codec).toBe(codec)
  expect(parse('HEVC Main10').bitDepth).toBe(10)
  for (const [label, source] of [['HDCAM', 'CAM'], ['HDTS', 'TS'], ['TELECINE', 'TS'], ['DVDSCR', 'SCR']]) expect(parse(label).lowQualitySource).toBe(source)
  expect(parse('Movie.ts').lowQualitySource).toBeUndefined()
  expect(parse('Episode.S01E01.1080p.ts').lowQualitySource).toBeUndefined()
  expect(parse('Movie.2020.TS.mkv').lowQualitySource).toBe('TS')
  expect(parse('Movie.2020.TS').lowQualitySource).toBe('TS')
  expect(parse('14.2 Mbps').bitrateMbps).toBe(14.2)
  expect(parse('4500 kbps').bitrateMbps).toBe(4.5)
  for (const label of ['15 Mb/s', '15 MB/s', '4500 kB/s']) expect(parse(label).bitrateMbps).toBeUndefined()
  expect(parse('Movie-NTb.mkv').publisher).toBe('NTb')
})

test('extracts embedded subtitles without confusing them with audio or anime groups', () => {
  const parse = (description: string, subtitles?: unknown[]) => parseStream({ description, subtitles, url: 'https://example.test/v' }, 'A')!
  for (const [label, subs] of [['Sub ITA', ['ITA']], ['SUB ITA ENG', ['ITA', 'ENG']], ['Sub.Ita.Eng', ['ITA', 'ENG']], ['SubITA', ['ITA']], ['ITA.SUB', ['ITA']], ['Multi-Sub', ['MULTI']], ['SoftSub', ['SUB']]] as const) expect(parse(label).embeddedSubs).toEqual(subs)
  expect(parse('Movie', [{ lang: 'ita' }, { lang: 'eng' }]).embeddedSubs).toEqual(['ITA', 'ENG'])
  for (const label of ['[SubsPlease] Anime', 'Submarine', 'Subject', 'Subway', 'Subtle']) expect(parse(label).embeddedSubs).toBeUndefined()
  expect(parse('ENG Sub ITA').languages).toEqual(['eng'])
  for (const label of ['SubITA', 'ITA.SUB', '💬 ITA / ENG', 'Multi-Sub ITA']) expect(parse(label).languages).toEqual([])
  expect(parse('Multi-Sub Sub ITA').embeddedSubs).toEqual(['MULTI', 'ITA'])
  expect(parse('Subtitles: Italian, English').embeddedSubs).toEqual(['ITA', 'ENG'])
  expect(parse('💬 ITA / ENG').embeddedSubs).toEqual(['ITA', 'ENG'])
  expect(parse('Movie', [{}]).embeddedSubs).toEqual(['SUB'])
  for (const tag of ['[1080p]', '[HEVC]', '[ITA]', '[2024]', '[10bit]', '[Dual Audio]', '[Sub ITA]', '[A1B2C3D4]']) expect(extractPublisher(`Movie ${tag}.mkv`)).toBeUndefined()
})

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

test('caps resolution, orders by cache/language/resolution/remux/size (HDR is not penalised: output is automatic) and dedupes releases', () => {
  const sample: StreamCandidate = { addonName: 'Test', title: 'Test', url: 'https://example.test/video', resolution: '1080p', hdr: null, remux: false, cached: true, languages: ['ita'], sizeBytes: 100 }
  const c = (title: string, patch: Partial<StreamCandidate> = {}): StreamCandidate => ({ ...sample, title, ...patch })
  const streams = [c('uncached', { cached: false }), c('english', { languages: ['eng'] }), c('hdr', { hdr: 'HDR' }), c('720p', { resolution: '720p' }), c('small', { remux: true }), c('large', { filename: 'Movie.mkv', sizeBytes: 200, remux: true }), c('duplicate', { filename: 'movie.MKV', sizeBytes: 200 }), c('4k', { resolution: '2160p' }), c('plain')]
  const settings = { ...DEFAULT_SETTINGS, player: { ...DEFAULT_SETTINGS.player, hdr: false, maxQuality: '1080p' as const } }
  expect(rankStreams(streams, settings).map((stream) => stream.title)).toEqual(['large', 'small', 'hdr', 'plain', '720p', 'english', 'uncached'])
})

const base: StreamCandidate = { addonName: 'Test', title: 'Test', url: 'https://example.test/video', resolution: '1080p', hdr: null, remux: false, cached: true, languages: [], sizeBytes: 100 }
const rankSettings = (maxQuality: '720p' | '1080p' | '2160p') => ({ ...DEFAULT_SETTINGS, player: { ...DEFAULT_SETTINGS.player, hdr: true, maxQuality } })

test('maxQuality is a preference: keeps the lowest source above the cap when nothing fits (core#3)', () => {
  const streams = [{ ...base, title: 'uhd-big', resolution: '2160p' as const, sizeBytes: 900 }, { ...base, title: 'uhd-small', resolution: '2160p' as const, sizeBytes: 100 }]
  expect(rankStreams(streams, rankSettings('1080p')).map((s) => s.title)).toEqual(['uhd-big', 'uhd-small'])
  const mixed = [...streams, { ...base, title: 'hd' }]
  expect(rankStreams(mixed, rankSettings('1080p')).map((s) => s.title)).toEqual(['hd'])
})

test('multi and untagged streams rank right after preferred languages, above other languages (core#3)', () => {
  const streams = [{ ...base, title: 'rus', languages: ['rus'] }, { ...base, title: 'untagged' }, { ...base, title: 'multi', languages: ['mul'] }, { ...base, title: 'eng', languages: ['eng'] }, { ...base, title: 'ita', languages: ['ita'] }]
  expect(rankStreams(streams, rankSettings('2160p')).map((s) => s.title).slice(0, 2)).toEqual(['ita', 'eng'])
  expect(rankStreams(streams, rankSettings('2160p')).map((s) => s.title).slice(-1)).toEqual(['rus'])
})

test('language detection ignores Sub segments and capitalised titles (core#3)', () => {
  const lang = (description: string) => parseStream({ name: 'T', description, url: 'https://example.test/v' }, 'A')?.languages
  expect(lang('Original (Eng) + Sub (Rus Eng ITA)')).toEqual(['eng'])
  expect(lang('The.Italian.Job.2003.1080p.BluRay')).toEqual([])
  expect(lang('Johnny English 2003 1080p')).toEqual([])
  expect(lang('Movie.2003.iTALiAN.1080p')).toEqual(['ita'])
})

test('drops debrid error streams and recognises extra cache markers (core#4)', () => {
  expect(parseStream({ name: 'Torrentio', title: 'Invalid AllDebrid API key', url: 'https://torrentio.strem.fun/videos/failed_access_v2.mp4' }, 'T')).toBeNull()
  expect(parseStream({ name: '[AD ⚠] Torrentio', description: 'Access denied', url: 'https://example.test/x' }, 'T')).toBeNull()
  expect(parseStream({ name: 'T', title: 'Expired subscription', url: 'https://example.test/x' }, 'T')).toBeNull()
  expect(parseStream({ name: 'T', url: 'https://torrentio.strem.fun/static/videos/error.mp4' }, 'T')).toBeNull()
  for (const name of ['AD+ Movie', '✅ Movie']) expect(parseStream({ name, url: 'https://example.test/v' }, 'A')?.cached).toBe(true)
  for (const name of ['⏳ AD+ Movie', '⬇️ Movie', 'AD download Movie']) expect(parseStream({ name, url: 'https://example.test/v' }, 'A')?.cached).toBe(false)
})

test('a "Download" file name or an ordinary /videos/ file keeps its cached flag and is not dropped (N14/C04)', () => {
  expect(parseStream({ name: '[AD+] 720p', description: 'Download.720p.mkv', url: 'https://example.test/a', behaviorHints: { cached: true } }, 'Addon')?.cached).toBe(true)
  expect(parseStream({ name: '[AD+] 720p', behaviorHints: { filename: 'Download.720p.mkv' }, url: 'https://example.test/a' }, 'Addon')?.cached).toBe(true)
  expect(parseStream({ name: '[AD download] ⚡', url: 'https://example.test/a' }, 'Addon')?.cached).toBe(false)
  expect(parseStream({ name: '1080p', url: 'https://cdn.example.test/videos/Valid.mp4' }, 'Addon')).not.toBeNull()
  expect(parseStream({ name: '1080p', url: 'https://cdn.example.test/videos/failed_access_v2.mp4' }, 'Addon')).toBeNull()
})

test('dedupes releases only within the same addon and keeps cached first', () => {
  const mk = (addonName: string, title: string, cached = true): StreamCandidate => ({
    ...base,
    addonName,
    title,
    filename: 'Movie.2024.1080p.mkv',
    sizeBytes: 2_000_000_000,
    cached
  })
  const streams = [
    mk('Torrentio', 't-uncached', false),
    mk('AIOStreams', 'aio-cached', true),
    mk('Torrentio', 't-cached', true),
    mk('AIOStreams', 'aio-dup', true)
  ]
  const ranked = rankStreams(streams, rankSettings('2160p'))
  expect(ranked.map((s) => `${s.addonName}:${s.title}`)).toEqual(['AIOStreams:aio-cached', 'Torrentio:t-cached'])
})
