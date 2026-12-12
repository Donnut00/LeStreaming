import type { InstalledAddon, MediaType, MetaDetail, MetaPreview } from '@shared/types'
import type { AddonClientService, AddonRegistryService, MetaService } from '../services'
import type { createTmdb } from '../addons/native/tmdb'
import { CINEMETA, TMDB } from '../addons/manifests'
import { supportsResource } from '../addons/registry'
import { timedLru } from './async'
import { imdbId, mergeDetails, present, readTmdbId, stremioDetail, tmdbKey } from './domain'

type Tmdb = ReturnType<typeof createTmdb>

export function createMeta(registry: AddonRegistryService, client: AddonClientService, tmdb: Tmdb) {
  let cache = timedLru<string, MetaDetail>()
  const knownImdb = timedLru<string, string>()
  const external = async (type: MediaType, id: number): Promise<string | null> => {
    try {
      return await knownImdb(tmdbKey(type, id), async () => {
        const result = await tmdb.imdb(type, id)
        if (!result) throw new Error()
        return result
      })
    } catch { return null }
  }
  const resolveTmdbId: MetaService['resolveTmdbId'] = async (type, id) =>
    readTmdbId(type, id) ?? (imdbId(id) && tmdb.available() ? await tmdb.find(type, id).catch(() => null) : null)
  const fromAddon = async (addon: InstalledAddon, type: MediaType, id: string): Promise<MetaDetail | null> => {
    const response = await client.fetchResource<{ meta?: unknown }>(addon, 'meta', type, id)
    return stremioDetail(response?.meta, type)
  }
  const service: MetaService = {
    resolveTmdbId,
    async resolveImdbId(type, id) {
      const direct = imdbId(id)
      if (direct) return direct
      const numeric = readTmdbId(type, id)
      return numeric !== null ? external(type, numeric) : imdbId((await service.get(type, id).catch(() => null))?.id) ?? null
    },
    get(type, id) {
      const memo = cache
      const enabled = tmdb.available()
      return memo(JSON.stringify([type, id, enabled]), async () => {
        const numeric = readTmdbId(type, id)
        const stremioId = numeric !== null ? await external(type, numeric) ?? id : id
        const registryList = await registry.list()
        const tmdbEnabled = registryList.some((a) => a.id === TMDB && a.enabled) && enabled
        const native = async (): Promise<MetaDetail | null> => {
          if (!tmdbEnabled) return null
          const resolved = numeric ?? await resolveTmdbId(type, stremioId)
          return resolved === null ? null : tmdb.detail(type, resolved)
        }
        const prioritized = registryList.filter((a) => a.enabled && a.kind === 'stremio' && (supportsResource(a, 'meta', type, stremioId) || supportsResource(a, 'meta', type, id)))
          .sort((a, b) => Number(b.id === CINEMETA) - Number(a.id === CINEMETA))
        const responses = await Promise.all([native().catch(() => null), ...prioritized.map(async (a) => {
          const tryAddon = (lookup: string) => supportsResource(a, 'meta', type, lookup) ? fromAddon(a, type, lookup).catch(() => null) : Promise.resolve(null)
          return await tryAddon(stremioId) ?? (id === stremioId ? null : await tryAddon(id))
        })])
        const merged = mergeDetails(responses.filter(present))
        if (!merged) throw new Error('Informazioni sul titolo non disponibili')
        if (stremioId !== id && merged.id === stremioId) void memo(JSON.stringify([type, stremioId, enabled]), async () => merged)
        return merged
      })
    }
  }
  const cinemetaCache = timedLru<string, MetaDetail>()
  return {
    ...service,
    invalidate: () => { cache = timedLru<string, MetaDetail>() },
    async cinemetaArtwork(type: MediaType, id: string): Promise<MetaPreview | null> {
      const addon = (await registry.listFor('meta', type, id)).find((a) => a.id === CINEMETA && a.kind === 'stremio')
      if (!addon) return null
      return cinemetaCache(JSON.stringify([type, id, addon.manifestUrl]), async () => {
        const meta = await fromAddon(addon, type, id)
        if (!meta) throw new Error('Informazioni sul titolo non disponibili')
        return meta
      })
    }
  }
}
