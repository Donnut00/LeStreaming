import { expect, it } from 'vitest'
import fixtures from './fixtures.json'
import * as domain from './domain'

it('normalises Cinemeta runtime, release year and nonstandard episode keys', () => {
  expect(domain?.stremioDetail(fixtures.cinemeta, 'series')).toMatchObject({ runtimeMin: 49, year: 2008, rating: 9.5, videos: [{ title: 'Pilot', overview: 'A chemistry teacher.', runtimeMin: 58 }] })
})

it('merges missing fields by episode number without replacing Italian text', () => {
  const cm = domain?.stremioDetail(fixtures.cinemeta, 'series')
  const tmdb = domain?.tmdbDetail(fixtures.tmdb, 'series', [fixtures.season])
  expect(tmdb).toMatchObject({ id: 'tt0903747', poster: 'https://image.tmdb.org/t/p/w342/poster.jpg', videos: [{ id: 'tt0903747:1:1', thumbnail: 'https://image.tmdb.org/t/p/w780/pilot.jpg', released: '2008-01-20' }] })
  expect(domain?.mergeDetails([tmdb!, cm!])).toMatchObject({ description: 'Un insegnante di chimica.', runtimeMin: 49, videos: [{ title: 'Questione di chimica', overview: 'A chemistry teacher.' }] })
})

it('advances by raw count and ends on an empty or repeated page', () => {
  const item = { id: 'tt1', type: 'movie' as const, name: 'Uno' }
  expect(domain.pageOf([item, item], 0, true, new Set(), 3)).toEqual({ items: [item], hasMore: true, nextSkip: 3 })
  const seen = new Set([item.id])
  expect(domain?.pageOf([item], 3, true, seen)).toEqual({ items: [], hasMore: false, nextSkip: 4 })
  expect(domain?.pageOf([], 4, true, seen)).toEqual({ items: [], hasMore: false, nextSkip: 4 })
})
