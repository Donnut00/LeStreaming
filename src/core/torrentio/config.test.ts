import { expect, test } from 'vitest'
import { buildTorrentioManifestUrl, parseTorrentioKey, parseTorrentioUrl } from './config'
import { DEFAULT_SETTINGS, type TorrentioConfig } from '@shared/types'

test('serializes the empty wire defaults without a path segment', () => {
  expect(buildTorrentioManifestUrl({ providers: [], sort: 'quality', languages: [], qualityfilter: [], debridoptions: [], minseeders: 0 }, null)).toBe('https://torrentio.strem.fun/manifest.json')
})

test('round-trips combinations of valid wire settings; never extracts credentials', () => {
  const base = DEFAULT_SETTINGS.torrentio
  for (const providers of [[], base.providers, ['yts', 'ilcorsaronero']]) {
    for (const sort of ['quality', 'qualitysize', 'seeders', 'size'] as const) {
      for (const limit of [undefined, 1, 25]) {
        const config: TorrentioConfig = { ...base, providers, sort, limit, minseeders: 5, sizefilter: '15GB,4.5GB' }
        const url = buildTorrentioManifestUrl(config, 'synthetic')
        expect(url.endsWith('|alldebrid=synthetic/manifest.json')).toBe(true)
        expect(parseTorrentioUrl(url.replace('https://', 'stremio://'))).toEqual(config)
      }
    }
  }
})

test('rejects foreign configurator links', () => {
  expect(parseTorrentioUrl('stremio://torrentio.strem.fun.evil.test/manifest.json')).toBeNull()
})

test('extracts the AllDebrid key typed into the official configurator (core#16)', () => {
  expect(parseTorrentioKey('stremio://torrentio.strem.fun/language=italian|alldebrid=ABC123/manifest.json')).toBe('ABC123')
  expect(parseTorrentioKey('https://torrentio.strem.fun/language=italian/manifest.json')).toBeNull()
  expect(parseTorrentioKey('https://evil.test/alldebrid=ABC123/manifest.json')).toBeNull()
  expect(parseTorrentioKey('https://torrentio.strem.fun/alldebrid=bad key!/manifest.json')).toBeNull()
})

test('omits nodownloadlinks at URL build time when includeUncached is true without mutating config', () => {
  const config: TorrentioConfig = {
    ...DEFAULT_SETTINGS.torrentio,
    debridoptions: ['nodownloadlinks', 'nocatalog']
  }
  const withFlag = buildTorrentioManifestUrl(config, 'synthetic', { includeUncached: true })
  expect(withFlag).toContain('debridoptions=nocatalog|')
  expect(withFlag).not.toContain('nodownloadlinks')
  expect(config.debridoptions).toEqual(['nodownloadlinks', 'nocatalog'])

  const withoutFlag = buildTorrentioManifestUrl(config, 'synthetic', { includeUncached: false })
  expect(withoutFlag).toContain('debridoptions=nodownloadlinks,nocatalog|')

  const onlyNoDownload: TorrentioConfig = { ...config, debridoptions: ['nodownloadlinks'] }
  expect(buildTorrentioManifestUrl(onlyNoDownload, 'synthetic', { includeUncached: true })).not.toContain('debridoptions=')
})

test('omits providers= from URL when providers is empty (all providers)', () => {
  const url = buildTorrentioManifestUrl({ ...DEFAULT_SETTINGS.torrentio, providers: [] }, 'synthetic')
  expect(url).not.toContain('providers=')
})
