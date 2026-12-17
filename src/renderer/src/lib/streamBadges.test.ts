import { describe, expect, it } from 'vitest'
import type { StreamCandidate } from '@shared/types'
import { compressionBadge, embeddedSubsBadge, estimateBitrateMbps, formatBitrate, mergeUniqueStreams, streamBadges } from './streamBadges'

const base: StreamCandidate = {
  addonName: 'Torrentio',
  url: 'https://x/y',
  title: 't',
  resolution: '1080p',
  hdr: null,
  remux: false,
  languages: [],
  cached: false
}

describe('streamBadges', () => {
  it('maps a rich stream', () => {
    const b = streamBadges({
      ...base,
      resolution: '2160p',
      hdr: 'DV',
      remux: true,
      cached: true,
      sizeBytes: 40 * 1024 ** 3,
      languages: ['ita', 'ENG']
    })
    expect(b.map((x) => x.label)).toEqual([
      'Pronto subito', '4K', 'Dolby Vision', 'Remux · Lossless', '40,0 GB', 'Italiano', 'Inglese'
    ])
  })
  it('plain stream has just quality', () => {
    expect(streamBadges(base).map((x) => x.label)).toEqual(['Full HD'])
  })
  it('unknown resolution has no quality badge', () => {
    expect(streamBadges({ ...base, resolution: '?' })).toEqual([])
  })
})

describe('bitrate badges', () => {
  it('estimates only from positive finite values', () => {
    expect(estimateBitrateMbps(750_000_000, 100)).toBe(1)
    for (const n of [0, -1, Infinity, NaN]) {
      expect(estimateBitrateMbps(n, 100)).toBeUndefined()
      expect(estimateBitrateMbps(750_000_000, n)).toBeUndefined()
    }
    expect(estimateBitrateMbps()).toBeUndefined()
    expect(formatBitrate(0.512, true)).toBe('~512 kbps')
    expect(formatBitrate(1, false)).toBe('1.0 Mbps')
  })
  it('prefers explicit bitrate and otherwise estimates with runtime', () => {
    const s = { ...base, sizeBytes: 750_000_000 }
    expect(streamBadges({ ...s, bitrateMbps: 2.45 }, { runtimeMin: 100 }).find((b) => b.key === 'bitrate')?.label).toBe('2.5 Mbps')
    expect(streamBadges(s, { runtimeMin: 100 }).find((b) => b.key === 'bitrate')?.label).toBe('~1.0 Mbps')
    expect(streamBadges(s, { runtimeMin: 200 }).find((b) => b.key === 'bitrate')?.label).toBe('~500 kbps')
    expect(streamBadges(s).some((b) => b.key === 'bitrate')).toBe(false)
  })
})

describe('compression badges', () => {
  it.each([
    [{ lowQualitySource: 'CAM', remux: true, codec: 'AV1' }, 'CAM · Bassa', 'comp-low'],
    [{ lowQualitySource: 'TS' }, 'TS · Bassa', 'comp-low'],
    [{ lowQualitySource: 'SCR' }, 'SCR · Bassa', 'comp-low'],
    [{ remux: true, codec: 'HEVC' }, 'Remux HEVC · Lossless', 'comp-best'],
    [{ remux: true, codec: 'AVC' }, 'Remux H.264 · Lossless', 'comp-best'],
    [{ codec: 'AV1', bitDepth: 10 }, 'AV1 10-bit · Ottima', 'comp-best'],
    [{ codec: 'HEVC' }, 'HEVC · Ottima', 'comp-best'],
    [{ codec: 'VP9', bitDepth: 10 }, 'VP9 10-bit · Buona', 'comp-good'],
    [{ codec: 'AVC', bitDepth: 10 }, 'H.264 10-bit · Media', 'comp-mid'],
    [{ codec: 'XviD' }, 'XviD · Bassa', 'comp-low'],
    [{ codec: 'MPEG-2' }, 'MPEG-2 · Bassa', 'comp-low'],
    [{ codec: 'VC-1' }, 'VC-1 · Bassa', 'comp-low']
  ] as const)('maps %o', (fields, label, tone) => {
    expect(compressionBadge({ ...base, ...fields })).toMatchObject({ label, tone, title: expect.any(String) })
  })
  it('omits unknown codecs', () => expect(compressionBadge(base)).toBeNull())
})

describe('embedded subtitle badges', () => {
  it.each([
    [['ITA', 'ENG', 'FRA', 'SPA'], 'Sub integrati: ITA, ENG, FRA +1'],
    [['MULTI', 'ITA', 'ENG', 'FRA'], 'Sub integrati: Multi (ITA, ENG)'],
    [['MULTI'], 'Sub integrati: Multi'],
    [['SUB'], 'Sub integrati']
  ])('formats %o', (embeddedSubs, label) => {
    expect(embeddedSubsBadge({ ...base, embeddedSubs })).toMatchObject({ label, tone: 'sub', title: expect.any(String) })
  })
  it('omits absent or empty subtitles', () => {
    expect(embeddedSubsBadge(base)).toBeNull()
    expect(embeddedSubsBadge({ ...base, embeddedSubs: [] })).toBeNull()
  })
  it('places technical badges before embedded subtitles and audio', () => {
    expect(streamBadges({ ...base, codec: 'AVC', bitrateMbps: 3, sizeBytes: 1_000_000, embeddedSubs: ['ITA'], languages: ['ita'] }).map((b) => b.key)).toEqual(['res', 'compression', 'bitrate', 'size', 'subs', 'lang-Italiano'])
  })
})

describe('mergeUniqueStreams', () => {
  it('deduplicates by url while preserving order', () => {
    const s1 = { ...base, url: 'https://a/1' }
    const s2 = { ...base, url: 'https://a/2' }
    const s3 = { ...base, url: 'https://a/3' }
    const merged = mergeUniqueStreams([s1, s2], [s2, s3, s1])
    expect(merged.map((s) => s.url)).toEqual(['https://a/1', 'https://a/2', 'https://a/3'])
  })
})
