import type { StremioManifest } from '@shared/types'

export const CINEMETA = 'com.linvo.cinemeta'
export const CINEMETA_URL = 'https://v3-cinemeta.strem.io/manifest.json'
export const TMDB = 'lestreaming.tmdb'
export const TRAKT = 'lestreaming.trakt'
const types = ['movie', 'series']
const genres = 'Action Adventure Animation Biography Comedy Crime Documentary Drama Family Fantasy History Horror Mystery Romance Sci-Fi Sport Thriller War Western'.split(' ')
const years = Array.from({ length: new Date().getFullYear() - 1919 }, (_, i) => String(new Date().getFullYear() - i))
const skip = { name: 'skip' }
const cinemeta: StremioManifest = {
  id: CINEMETA, name: 'Cinemeta', version: '3.0.0', types,
  resources: ['catalog', 'meta'], idPrefixes: ['tt'],
  catalogs: ['top', 'year', 'imdbRating'].flatMap((id) => types.map((type) => ({
    id, type, extra: [id === 'year' ? { name: 'genre', isRequired: true, options: years } : { name: 'genre', options: genres }, skip, ...(id === 'top' ? [{ name: 'search' }] : [])]
  })))
}
const native = (id: string, name: string, description: string, rows: Record<string, string>, resources: string[]): StremioManifest => ({
  id, name, description, version: '1.0.0', types, resources,
  behaviorHints: { configurable: true },
  catalogs: Object.entries(rows).flatMap(([id, name]) => types.map((type) => ({
    id, name, type, extra: [skip, ...(id === 'genre' ? [{ name: 'genre', isRequired: true }] : [])]
  })))
})

export const seeds = [
  { url: CINEMETA_URL, fallback: cinemeta },
  { url: '', fallback: native(TMDB, 'TMDB', 'Cataloghi e informazioni in italiano.', {
    trending: 'Di tendenza', popular: 'Popolari', top_rated: 'Più votati', genre: 'Per genere'
  }, ['catalog', 'meta']) },
  { url: '', fallback: native(TRAKT, 'Trakt', 'Cataloghi, lista da guardare e raccomandazioni.', {
    trending: 'Di tendenza', popular: 'Popolari', anticipated: 'Più attesi', watchlist: 'Watchlist', recommendations: 'Raccomandati'
  }, ['catalog']) },
  { url: 'https://opensubtitles-v3.strem.io/manifest.json', fallback: {
    id: 'org.stremio.opensubtitlesv3', name: 'OpenSubtitles v3', version: '1.0.0', types,
    resources: ['subtitles'], idPrefixes: ['tt'], catalogs: []
  } satisfies StremioManifest }
]
