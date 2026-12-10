import { describe, expect, it } from 'vitest'
import type { InstalledAddon } from '@shared/types'
import { configPageFor, reorderedAddonIds } from './addonRoutes'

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
})
