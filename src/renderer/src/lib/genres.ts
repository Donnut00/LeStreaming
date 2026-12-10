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

/** True when the 'Tutti' chip should be shown (not required and not a year-only list). */
export function allowsAllGenres(row: Pick<CatalogRow, 'genres' | 'genreRequired'>): boolean {
  if (row.genreRequired) return false
  return !isYearGenreList(row.genres)
}

/** Valid default genre for a row: first option when 'Tutti' is hidden, undefined ('Tutti') otherwise. */
export function defaultGenreForRow(row: Pick<CatalogRow, 'genres' | 'genreRequired'>): string | undefined {
  if (!row.genres || row.genres.length === 0) return undefined
  return allowsAllGenres(row) ? undefined : row.genres[0]
}

/**
 * Genre to use for a row given what the user chose earlier in this session.
 * `stored`: undefined = never chosen, null = "Tutti" chosen, string = a genre.
 * Falls back to the row default when the stored choice is no longer valid (addon changed).
 */
export function resolveRowGenre(
  row: Pick<CatalogRow, 'genres' | 'genreRequired'>,
  stored: string | null | undefined
): string | undefined {
  const fallback = defaultGenreForRow(row)
  if (stored === undefined) return fallback
  if (stored === null) return allowsAllGenres(row) ? undefined : fallback
  return row.genres?.includes(stored) ? stored : fallback
}
