import { describe, expect, it } from 'vitest'
import { allowsAllGenres, defaultGenreForRow, genreLabelIt, isYearGenreList, resolveRowGenre } from './genres'

describe('genres helpers', () => {
  it('translates common English genres to Italian and preserves others', () => {
    expect(genreLabelIt('Action')).toBe('Azione')
    expect(genreLabelIt('Sci-Fi')).toBe('Fantascienza')
    expect(genreLabelIt('Comedy')).toBe('Commedia')
    expect(genreLabelIt('2025')).toBe('2025')
    expect(genreLabelIt('Drammatico')).toBe('Drammatico')
  })

  it('detects year-only genre lists', () => {
    expect(isYearGenreList(['2026', '2025', '2024'])).toBe(true)
    expect(isYearGenreList(['Action', 'Comedy'])).toBe(false)
    expect(isYearGenreList([])).toBe(false)
    expect(isYearGenreList(undefined)).toBe(false)
  })

  it('picks a valid default genre per row', () => {
    expect(defaultGenreForRow({ genres: ['2026', '2025'] })).toBe('2026')
    expect(defaultGenreForRow({ genres: ['Action', 'Comedy'] })).toBeUndefined()
    expect(defaultGenreForRow({ genres: ['Action', 'Comedy'], genreRequired: true })).toBe('Action')
    expect(defaultGenreForRow({ genres: undefined })).toBeUndefined()
  })

  it('hides All chip when genre is required or list is year-only', () => {
    expect(allowsAllGenres({ genres: ['Action', 'Comedy'] })).toBe(true)
    expect(allowsAllGenres({ genres: ['Action', 'Comedy'], genreRequired: true })).toBe(false)
    expect(allowsAllGenres({ genres: ['2026', '2025'] })).toBe(false)
    expect(allowsAllGenres({ genres: undefined, genreRequired: true })).toBe(false)
  })

  it('resolves the stored genre against the row options', () => {
    const row = { genres: ['Action', 'Comedy'] }
    expect(resolveRowGenre(row, undefined)).toBeUndefined()
    expect(resolveRowGenre(row, 'Comedy')).toBe('Comedy')
    expect(resolveRowGenre(row, null)).toBeUndefined()
    expect(resolveRowGenre(row, 'Gone')).toBeUndefined()
    const required = { genres: ['Action', 'Comedy'], genreRequired: true }
    expect(resolveRowGenre(required, null)).toBe('Action')
    expect(resolveRowGenre(required, 'Comedy')).toBe('Comedy')
    expect(resolveRowGenre(required, 'Gone')).toBe('Action')
  })
})
