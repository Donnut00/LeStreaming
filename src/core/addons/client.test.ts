import { expect, it, vi } from 'vitest'
import * as client from './client'

it('keeps the configured manifest prefix and encodes extras in the path', async () => {
  expect(client?.resourceUrl('stremio://addon.example/a%2Fb/manifest.json?token=x', 'subtitles', 'series', 'tt123:1:2', { filename: 'a & b.mkv', videoSize: 123 })).toBe('https://addon.example/a%2Fb/subtitles/series/tt123:1:2/filename=a%20%26%20b.mkv&videoSize=123.json?token=x')
})

it('allows redirects only for the public Cinemeta catalog endpoint', async () => {
  const request = vi.fn<typeof fetch>(async () => Response.json({ metas: [] }))
  const transport = client.createAddonClient(request)
  const manifest = { id: 'com.linvo.cinemeta', name: 'Cinemeta', version: '1', types: ['movie'], resources: ['catalog'], catalogs: [] }
  const addon = { id: manifest.id, manifest, manifestUrl: 'https://v3-cinemeta.strem.io/manifest.json', order: 0, enabled: true, configurable: false, kind: 'stremio' as const }
  await transport.fetchResource(addon, 'catalog', 'movie', 'top')
  await transport.fetchResource({ ...addon, manifestUrl: `${addon.manifestUrl}?token=private` }, 'catalog', 'movie', 'top')
  expect(request.mock.calls.map(([, init]) => init?.redirect)).toEqual(['follow', 'error'])
})

it('aborts on timeout without disclosing the URL', async () => {
  const request = vi.fn<typeof fetch>((_, init) => new Promise((_, reject) => {
    init?.signal?.addEventListener('abort', () => reject(new Error('private-key')))
  }))
  await expect(client?.fetchJson(request, 'https://addon.example/private-key', 'Cinema', 5)).rejects.toThrow(/^Cinema: richiesta non riuscita$/)
})
