import { expect, test, vi } from 'vitest'
import { DEFAULT_SETTINGS, type InstalledAddon } from '@shared/types'
import type { StreamsPartialEvent } from '@shared/ipc'
import type { AddonClientService } from '../services'
import { createStreamsFinder } from './find'

function install(id: string): InstalledAddon {
  return { id, manifestUrl: 'https://example.test/manifest.json', manifest: { id, version: '1', name: id, types: ['series'], resources: ['stream'], catalogs: [] }, enabled: true, order: 0, kind: 'stremio', configurable: false }
}

test('queries addons concurrently, resolves the episode id and isolates failures', async () => {
  const addons = [install('slow'), install('fast')]
  const listFor = vi.fn(async () => addons)
  const events: StreamsPartialEvent[] = []
  const calls: unknown[] = []
  let reject!: () => void
  const client: AddonClientService = {
    async fetchResource<T>(...args: Parameters<AddonClientService['fetchResource']>): Promise<T> {
      const [addon, ...rest] = args
      calls.push(rest)
      if (addon.id === 'slow') await new Promise<never>((_, fail) => { reject = () => fail(new Error('timeout')) })
      return { streams: [{ infoHash: 'no-http' }, { name: '[AD+] 1080p', url: 'https://example.test/stream' }] } as T
    }
  }
  const resolveImdbId = vi.fn(async () => 'tt123')
  const find = createStreamsFinder({ client, registry: { list: async () => addons, listFor, remove: async () => {}, installFromUrl: async () => addons[0] }, meta: { resolveImdbId, resolveTmdbId: async () => null, get: async () => { throw new Error('not used') } }, settings: { get: () => DEFAULT_SETTINGS }, emit: (_event, payload) => events.push(payload) })
  const result = find('series', 'tmdb:series:42:1:3')
  await vi.waitFor(() => expect(events).toHaveLength(1))
  expect(resolveImdbId).toHaveBeenCalledWith('series', 'tmdb:series:42')
  expect(listFor).toHaveBeenCalledWith('stream', 'series', 'tt123:1:3')
  expect(calls).toEqual(Array(2).fill(['stream', 'series', 'tt123:1:3', undefined, 25000]))
  expect(events[0]).toMatchObject({ addonName: 'fast', videoId: 'tmdb:series:42:1:3', done: false, streams: [{ cached: true, resolution: '1080p' }] })
  reject()
  await expect(result).resolves.toHaveLength(1)
  expect(events[1]).toMatchObject({ addonName: 'slow', done: true, streams: [] })
})

test('emits a terminal streams:partial when no stream addon is enabled (core#17)', async () => {
  const events: StreamsPartialEvent[] = []
  const find = createStreamsFinder({ client: { fetchResource: async () => { throw new Error('unused') } }, registry: { list: async () => [], listFor: async () => [], remove: async () => {}, installFromUrl: async () => install('x') }, meta: { resolveImdbId: async () => null, resolveTmdbId: async () => null, get: async () => { throw new Error('not used') } }, settings: { get: () => DEFAULT_SETTINGS }, emit: (_event, payload) => events.push(payload) })
  await expect(find('movie', 'tt1')).resolves.toEqual([])
  expect(events).toEqual([{ videoId: 'tt1', addonName: '', streams: [], done: true }])
})
