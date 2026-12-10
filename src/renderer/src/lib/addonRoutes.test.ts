import { describe, expect, it } from 'vitest'
import type { InstalledAddon } from '@shared/types'
import { configPageFor, isAioStreamsConfigured, redactUrls, reorderedAddonIds, safeHost } from './addonRoutes'

const a = (id: string, name = ''): Pick<InstalledAddon, 'id' | 'manifest'> => ({
  id,
  manifest: { id, name, version: '1', types: [], resources: [], catalogs: [] }
})

describe('addonRoutes', () => {
  it('detects configurable addons', () => {
    expect(configPageFor(a('torrentio-addon'))).toBe('torrentio')
    expect(configPageFor(a('x', 'AIOStreams'))).toBe('aiostreams')
    expect(configPageFor(a('native:tmdb'))).toBe('tmdb')
    expect(configPageFor(a('org.stremio.opensubtitlesv3'))).toBe('opensubtitles')
    expect(configPageFor(a('cinemeta'))).toBeNull()
  })
  it('reorders ids', () => {
    expect(reorderedAddonIds(['a', 'b', 'c'], 'b', 'up')).toEqual(['b', 'a', 'c'])
    expect(reorderedAddonIds(['a', 'b', 'c'], 'a', 'up')).toBeNull()
    expect(reorderedAddonIds(['a', 'b', 'c'], 'c', 'down')).toBeNull()
  })
  it('extracts safe host without leaking path or credentials', () => {
    expect(safeHost('https://torrentio.strem.fun/alldebrid=SECRET/manifest.json')).toBe('torrentio.strem.fun')
    expect(safeHost('stremio://user:pass@addon.example.com/tok/manifest.json')).toBe('addon.example.com')
    expect(safeHost('')).toBeNull()
    expect(safeHost('not a url')).toBeNull()
  })
  it('redacts secret-bearing URLs in error messages', () => {
    expect(redactUrls('Failed https://torrentio.strem.fun/alldebrid=SECRET/manifest.json: 403')).toBe(
      'Failed torrentio.strem.fun: 403'
    )
  })
  it('checks AIOStreams configured state for both uuid and configured shapes', () => {
    expect(isAioStreamsConfigured({ instance: 'https://x', hasPassword: true, uuid: 'u1' })).toBe(true)
    expect(isAioStreamsConfigured({ instance: 'https://x', hasPassword: false, uuid: 'u1' })).toBe(false)
    expect(
      isAioStreamsConfigured({ instance: 'https://x', hasPassword: false, configured: true } as unknown as Parameters<
        typeof isAioStreamsConfigured
      >[0])
    ).toBe(true)
    expect(
      isAioStreamsConfigured({ instance: 'https://x', hasPassword: true, configured: false } as unknown as Parameters<
        typeof isAioStreamsConfigured
      >[0])
    ).toBe(false)
  })
})
