import { describe, expect, it } from 'vitest'
import type { InstalledAddon } from '@shared/types'
import { configPageFor, isAioStreamsConfigured, isAlreadyInstalledError, redactUrls, reorderedAddonIds, safeHost } from './addonRoutes'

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
  it('treats AIOStreams as configured only with account and password', () => {
    expect(isAioStreamsConfigured({ instance: 'https://x', configured: true, hasPassword: true })).toBe(true)
    expect(isAioStreamsConfigured({ instance: 'https://x', configured: true, hasPassword: false })).toBe(false)
    expect(isAioStreamsConfigured({ instance: 'https://x', configured: false, hasPassword: true })).toBe(false)
  })
  it('detects already-installed error messages', () => {
    expect(isAlreadyInstalledError(new Error('Questo addon è già installato'))).toBe(true)
    expect(isAlreadyInstalledError(new Error('Addon already installed'))).toBe(true)
    expect(isAlreadyInstalledError(new Error('HTTP 404 Not Found'))).toBe(false)
    expect(isAlreadyInstalledError('unknown')).toBe(false)
  })
})
