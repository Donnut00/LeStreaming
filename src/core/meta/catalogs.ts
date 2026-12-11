import type { CatalogPage, CatalogRow, InstalledAddon, MediaType, MetaPreview, SearchResults, StremioCatalogDef } from '@shared/types'
import type { AddonClientService, AddonRegistryService, MetaService } from '../services'
import type { createTmdb } from '../addons/native/tmdb'
import type { createTrakt } from '../addons/native/trakt'
import { CINEMETA, TMDB, TRAKT } from '../addons/manifests'
import { mapLimited, timedLru } from './async'
import { array, pageOf, present, readTmdbId, stremioPreview } from './domain'

type Tmdb = ReturnType<typeof createTmdb>
type Trakt = ReturnType<typeof createTrakt>
const mediaType = (type: string): type is MediaType => type === 'movie' || type === 'series'
const label = (type: MediaType): string => type === 'movie' ? 'Film' : 'Serie'
const cinemetaLabels: Record<string, string> = { top: 'popolari', year: 'per anno', imdbRating: 'più votati' }
const emptyPage = (skip: number): CatalogPage => ({ items: [], hasMore: false, nextSkip: skip })
const hasExtra = (catalog: StremioCatalogDef, name: string): boolean => Boolean(catalog.extra?.some((e) => e.name === name))
const validExtras = (catalog: StremioCatalogDef, allowed: string[]): boolean => !(catalog.extra ?? []).some((e) => e.isRequired && !allowed.includes(e.name))

export function createCatalogs(registry: AddonRegistryService, client: AddonClientService, meta: MetaService, tmdb: Tmdb, trakt: Trakt) {
  interface RawPage { items: MetaPreview[]; count: number; hasNext: boolean }
  let pageCache = timedLru<string, RawPage>(512, 5 * 60_000)
  const histories = new Map<string, { before: Map<number, string[]>; expires: number }>()
  const definitions = async () => (await registry.list()).filter((a) => a.enabled).flatMap((addon) =>
    addon.manifest.catalogs.flatMap((catalog) => mediaType(catalog.type) ? [{ addon, catalog, type: catalog.type }] : []))
  const remote = async (addon: InstalledAddon, type: MediaType, id: string, extra: Record<string, string | number>): Promise<RawPage> => {
    const response = await client.fetchResource<{ metas?: unknown }>(addon, 'catalog', type, id, extra)
    const raw = array(response?.metas)
    return { items: raw.map((item) => stremioPreview(item, type)).filter(present), count: raw.length, hasNext: true }
  }
  const info = async () => (await Promise.all((await definitions()).map(async ({ addon, catalog, type }) => {
    if (!validExtras(catalog, ['genre'])) return null
    if (addon.kind === 'native' && ((addon.id === TMDB && !tmdb.available()) || (addon.id === TRAKT && !trakt.available(catalog.id)))) return null
    const genreDef = catalog.extra?.find((e) => e.name === 'genre')
    const genres = addon.kind === 'native' && addon.id === TMDB && genreDef
      ? (await tmdb.genres(type).catch(() => [])).map((g) => g.name) : genreDef?.options
    if (genreDef?.isRequired && !genres?.length) return null
    const name = addon.id === CINEMETA ? cinemetaLabels[catalog.id] ?? catalog.name : catalog.name
    const row: CatalogRow = {
      key: JSON.stringify([addon.id, type, catalog.id]), addonId: addon.id, type, catalogId: catalog.id,
      title: `${label(type)}${name ? ` ${name}` : ''} · ${addon.manifest.name}`,
      extraSupported: { genre: Boolean(genreDef), skip: hasExtra(catalog, 'skip'), search: hasExtra(catalog, 'search') }, genres, genreRequired: Boolean(genreDef?.isRequired)
    }
    return { addon, row, genreDef }
  }))).filter(present)
  return {
    invalidate() { histories.clear(); pageCache = timedLru<string, RawPage>(512, 5 * 60_000) },
    async listRows(): Promise<CatalogRow[]> { return (await info()).map(({ row }) => row) },
    async loadPage(rowKey: string, skip: number, genre?: string): Promise<CatalogPage> {
      if (!Number.isSafeInteger(skip) || skip < 0) return emptyPage(0)
      const config = (await info()).find(({ row }) => row.key === rowKey)
      if (!config) return emptyPage(skip)
      const { addon, row, genreDef } = config
      if (!row.extraSupported.skip && skip > 0) return emptyPage(skip)
      if (genreDef?.isRequired && !genre) genre = row.genres?.[0]
      if (!genreDef) genre = undefined
      const key = JSON.stringify([rowKey, genre])
      try {
        const load = (): Promise<RawPage> => {
          if (addon.kind === 'native' && addon.id === TMDB) return tmdb.catalog(row.type, row.catalogId, skip, genre)
          if (addon.kind === 'native' && addon.id === TRAKT) return trakt.catalog(row.type, row.catalogId, skip)
          return remote(addon, row.type, row.catalogId, { ...(row.extraSupported.skip ? { skip } : {}), ...(genre ? { genre } : {}) })
        }
        // Private Trakt results must not survive sign-out or a different login.
        const privateTrakt = addon.id === TRAKT && ['watchlist', 'recommendations'].includes(row.catalogId)
        const raw = privateTrakt ? await load() : await pageCache(JSON.stringify([key, skip]), load)
        const now = Date.now()
        const old = histories.get(key)
        const history = old && old.expires > now ? old.before : new Map<number, string[]>()
        const seen = new Set([...history].filter(([offset]) => offset < skip).flatMap(([, ids]) => ids))
        const page = pageOf(raw.items, skip, row.extraSupported.skip && raw.hasNext, seen, raw.count)
        history.set(skip, raw.items.map((item) => item.id))
        histories.delete(key)
        histories.set(key, { before: history, expires: now + 5 * 60_000 })
        if (histories.size > 256) histories.delete(histories.keys().next().value!)
        return page
      } catch { return { ...emptyPage(skip), failed: true } }
    },
    async search(query: string): Promise<SearchResults> {
      const q = query.trim()
      if (!q) return { movies: [], series: [], people: [] }
      const [list, defs] = await Promise.all([registry.list(), definitions()])
      const useTmdb = list.some((a) => a.enabled && a.id === TMDB) && tmdb.available()
      const searchable = defs.filter(({ addon, catalog }) => addon.kind === 'stremio' && hasExtra(catalog, 'search') && validExtras(catalog, ['search', 'skip']))
      const failedProviders = new Set<string>()
      const failed = (name: string) => (): never[] => { failedProviders.add(name); return [] }
      const [groups, people] = await Promise.all([
        Promise.all([
          useTmdb ? tmdb.search(q).catch(failed('TMDB')) : Promise.resolve([]),
          ...searchable.map(({ addon, catalog, type }) => remote(addon, type, catalog.id, { search: q, ...(catalog.extra?.some((e) => e.name === 'skip' && e.isRequired) ? { skip: 0 } : {}) }).then((page) => page.items).catch(failed(addon.manifest.name)))
        ]),
        tmdb.available() ? tmdb.searchPeople(q).catch(() => []) : Promise.resolve([])
      ])
      const unique = new Map<string, MetaPreview>()
      for (const item of groups.flat()) unique.set(`${item.type}:${item.id}`, unique.get(`${item.type}:${item.id}`) ?? item)
      const resolved = await mapLimited([...unique.values()], async (m) => {
        if (!useTmdb || readTmdbId(m.type, m.id) === null) return m
        const imdb = await meta.resolveImdbId(m.type, m.id).catch(() => null)
        return imdb ? { ...m, id: imdb } : m
      })
      const items = new Map<string, MetaPreview>()
      for (const m of resolved) {
        const key = `${m.type}:${m.id}`, prev = items.get(key)
        items.set(key, prev ? { ...prev, poster: prev.poster ?? m.poster, background: prev.background ?? m.background, year: prev.year ?? m.year, rating: prev.rating ?? m.rating, genres: prev.genres ?? m.genres } : m)
      }
      return { movies: [...items.values()].filter((m) => m.type === 'movie'), series: [...items.values()].filter((m) => m.type === 'series'), people, ...(failedProviders.size ? { failedProviders: [...failedProviders] } : {}) }
    }
  }
}
