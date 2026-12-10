import type { LeApi, StreamsPartialEvent } from '@shared/ipc'
import type { MediaType } from '@shared/types'
import type { AddonClientService, AddonRegistryService, MetaService, SettingsReader } from '../services'
import { parseStream, rankStreams } from './labels'

export async function resolveVideoId(meta: MetaService, type: MediaType, id: string): Promise<string> {
  if (/^tt\d+(?::\d+:\d+)?$/.test(id)) return id
  const suffix = type === 'series' ? id.match(/:\d+:\d+$/)?.[0] ?? '' : ''
  const imdb = await meta.resolveImdbId(type, suffix ? id.slice(0, -suffix.length) : id).catch(() => null)
  return imdb && /^tt\d+$/.test(imdb) ? imdb + suffix : id
}

export function createStreamsFinder(deps: {
  registry: AddonRegistryService
  client: AddonClientService
  meta: MetaService
  settings: SettingsReader
  emit: (event: 'streams:partial', payload: StreamsPartialEvent) => void
}): LeApi['streamsFind'] {
  return async (type, videoId) => {
    const id = await resolveVideoId(deps.meta, type, videoId)
    const addons = await deps.registry.listFor('stream', type, id)
    const settings = deps.settings.get()
    if (addons.length === 0) deps.emit('streams:partial', { videoId, addonName: '', streams: [], done: true })
    let pending = addons.length
    const results = await Promise.all(addons.map(async (addon) => {
      const addonName = addon.manifest.name
      const result = await deps.client.fetchResource<{ streams?: unknown[] }>(addon, 'stream', type, id, undefined, 25_000).catch(() => null)
      const streams = (Array.isArray(result?.streams) ? result.streams : []).flatMap((raw) => parseStream(raw, addonName) ?? [])
      deps.emit('streams:partial', { videoId, addonName, streams: rankStreams(streams, settings), done: --pending === 0 })
      return streams
    }))
    return rankStreams(results.flat(), settings)
  }
}
