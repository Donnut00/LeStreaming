import { describe, expect, it } from 'vitest'
import type { StreamCandidate } from '@shared/types'
import { mergeUniqueStreams, streamBadges } from './streamBadges'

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
      'Pronto subito', '4K', 'Dolby Vision', 'REMUX', '40,0 GB', 'Italiano', 'Inglese'
    ])
  })
  it('plain stream has just quality', () => {
    expect(streamBadges(base).map((x) => x.label)).toEqual(['Full HD'])
  })
  it('unknown resolution has no quality badge', () => {
    expect(streamBadges({ ...base, resolution: '?' })).toEqual([])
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
