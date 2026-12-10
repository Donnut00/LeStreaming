import type { CatalogRow } from '@shared/types'

const GENRE_IT: Record<string, string> = {
  action: 'Azione',
  'action & adventure': 'Azione e avventura',
  adventure: 'Avventura',
  animation: 'Animazione',
  biography: 'Biografico',
  comedy: 'Commedia',
  crime: 'Poliziesco',
  documentary: 'Documentario',
  drama: 'Drammatico',
  family: 'Famiglia',
  fantasy: 'Fantasy',
  'film-noir': 'Noir',
  history: 'Storico',
  horror: 'Horror',
  kids: 'Bambini',
  music: 'Musica',
  musical: 'Musical',
  mystery: 'Giallo',
  news: 'Notizie',
  reality: 'Reality',
  'reality-tv': 'Reality',
  romance: 'Romantico',
  'sci-fi': 'Fantascienza',
  'sci-fi & fantasy': 'Fantascienza e fantasy',
  'science fiction': 'Fantascienza',
  soap: 'Soap opera',
  sport: 'Sport',
  talk: 'Talk show',
  'talk-show': 'Talk show',
  thriller: 'Thriller',
  'tv movie': 'Film TV',
  war: 'Guerra',
  'war & politics': 'Guerra e politica',
  western: 'Western'
}

/** Translates common English catalog genre names to Italian; leaves Italian/year/unknown names intact. */
export function genreLabelIt(genre: string): string {
  return GENRE_IT[genre.trim().toLowerCase()] ?? genre
}

/** True when every option in the genre list is a 4-digit year (e.g. Cinemeta 'year' catalog). */
export function isYearGenreList(genres: readonly string[] | undefined): boolean {
  return Boolean(genres && genres.length > 0 && genres.every((g) => /^\d{4}$/.test(g.trim())))
}

/** Valid default genre for a row: first option for year-only lists, undefined ('Tutti') otherwise. */
export function defaultGenreForRow(row: Pick<CatalogRow, 'genres'>): string | undefined {
  if (!row.genres || row.genres.length === 0) return undefined
  return isYearGenreList(row.genres) ? row.genres[0] : undefined
}
