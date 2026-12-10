import { describe, expect, it } from 'vitest'
import type { StreamCandidate } from '@shared/types'
import { streamBadges } from './streamBadges'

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
