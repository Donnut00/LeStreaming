import { describe, expect, it } from 'vitest'
import { languageName, languageNames } from './languages'

describe('languages', () => {
  it('maps codes and names to Italian', () => {
    expect(languageName('ita')).toBe('Italiano')
    expect(languageName('ENG')).toBe('Inglese')
    expect(languageName('italian')).toBe('Italiano')
    expect(languageName('multi')).toBe('Più lingue')
  })
  it('falls back to upper case', () => {
    expect(languageName('xyz')).toBe('XYZ')
    expect(languageName('')).toBe('')
  })
  it('dedupes names', () => {
    expect(languageNames(['ita', 'it', 'eng'])).toEqual(['Italiano', 'Inglese'])
  })
})
