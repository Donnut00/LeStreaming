import { expect, it } from 'vitest'
import type { InstalledAddon } from '@shared/types'
import { createCatalogs } from './catalogs'

const addon = (id: string): InstalledAddon => ({ id, manifestUrl: 'https://x.test/manifest.json', manifest: { id, name: `N-${id}`, version: '1', types: ['movie'], resources: ['catalog'], catalogs: [{ type: 'movie', id: 'top', name: 'Top', extra: [{ name: 'search' }] }] }, enabled: true, order: 0, kind: 'stremio', configurable: false })

function setup(fetchResource: (a: InstalledAddon) => Promise<unknown>, addons = [addon('ok'), addon('bad')]) {
  const registry = { list: async () => addons, listFor: async () => addons, remove: async () => {}, installFromUrl: async () => addons[0] }
  const client = { fetchResource: (a: InstalledAddon) => fetchResource(a) as never }
  const tmdb = { available: () => false } as never
  const trakt = { available: () => false } as never
  const meta = { resolveImdbId: async () => null, resolveTmdbId: async () => null, get: async () => { throw new Error('unused') } }
  return createCatalogs(registry, client, meta, tmdb, trakt)
}

it('marks a provider error as failed, distinct from an empty page (N05/U07)', async () => {
  const catalogs = setup(async () => { throw new Error('down') }, [addon('bad')])
  const row = (await catalogs.listRows())[0]
  expect(await catalogs.loadPage(row.key, 0)).toMatchObject({ items: [], failed: true })
  const empty = setup(async () => ({ metas: [] }), [addon('ok')])
  const emptyRow = (await empty.listRows())[0]
  expect((await empty.loadPage(emptyRow.key, 0)).failed).toBeUndefined()
})

it('reports the providers whose search failed (N05)', async () => {
  const catalogs = setup(async (a) => { if (a.id === 'bad') throw new Error('down'); return { metas: [{ id: 'tt1', type: 'movie', name: 'Film' }] } })
  const result = await catalogs.search('film')
  expect(result.failedProviders).toEqual(['N-bad'])
  expect(result.movies).toHaveLength(1)
  expect(result.people).toEqual([])
  expect((await setup(async () => ({ metas: [] }), [addon('ok')]).search('x')).failedProviders).toBeUndefined()
})

it('includes SearchResults.people when TMDB is available', async () => {
  const registry = { list: async () => [], listFor: async () => [], remove: async () => {}, installFromUrl: async () => addon('a') }
  const client = { fetchResource: async () => ({}) as never }
  const tmdb = {
    available: () => true,
    search: async () => [],
    searchPeople: async (q: string) => q === 'brad pit' ? [{ id: '287', name: 'Brad Pitt', similarity: 0.875, movies: [], series: [] }] : []
  } as never
  const trakt = { available: () => false } as never
  const meta = { resolveImdbId: async () => null, resolveTmdbId: async () => null, get: async () => { throw new Error('unused') } }
  const catalogs = createCatalogs(registry, client, meta, tmdb, trakt)
  const result = await catalogs.search('brad pit')
  expect(result.people).toMatchObject([{ id: '287', name: 'Brad Pitt' }])
})
