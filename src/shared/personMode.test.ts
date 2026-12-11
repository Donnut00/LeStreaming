import { describe, expect, it } from 'vitest'
import type { MetaPreview, PersonMatch } from './types'
import { defaultPersonTab, isActorQuery, resolvePersonTab } from './personMode'

const dummyMovie: MetaPreview = { id: 'tmdb:movie:1', type: 'movie', name: 'Film' }

const makePerson = (overrides: Partial<PersonMatch>): PersonMatch => ({
  id: '1',
  name: 'Robert De Niro',
  similarity: 1,
  department: 'Acting',
  popularity: 50,
  movies: [dummyMovie],
  series: [],
  ...overrides
})

describe('isActorQuery', () => {
  it('returns true when best person has similarity >= 0.85 and is Acting with credits', () => {
    expect(isActorQuery([makePerson({ similarity: 0.85, department: 'Acting' })])).toBe(true)
    expect(isActorQuery([makePerson({ similarity: 1, department: 'Acting' })])).toBe(true)
  })

  it('returns false when similarity < 0.85', () => {
    expect(isActorQuery([makePerson({ similarity: 0.84, department: 'Acting' })])).toBe(false)
  })

  it('returns false when best person is not Acting and popularity does not dominate', () => {
    expect(
      isActorQuery([
        makePerson({ department: 'Directing', popularity: 10 }),
        makePerson({ id: '2', department: 'Acting', popularity: 8 })
      ])
    ).toBe(false)
  })

  it('returns true when best person is not Acting but popularity strongly dominates', () => {
    expect(
      isActorQuery([
        makePerson({ department: 'Directing', popularity: 60 }),
        makePerson({ id: '2', department: 'Acting', popularity: 10 })
      ])
    ).toBe(true)
  })

  it('returns false when people list is empty or best person has no credits', () => {
    expect(isActorQuery([])).toBe(false)
    expect(isActorQuery([makePerson({ movies: [], series: [] })])).toBe(false)
  })
})

describe('defaultPersonTab', () => {
  it('picks film when movies exist', () => {
    expect(defaultPersonTab(130, 6)).toBe('film')
    expect(defaultPersonTab(1, 0)).toBe('film')
  })

  it('falls back to serie when movies count is 0', () => {
    expect(defaultPersonTab(0, 6)).toBe('serie')
  })
})

describe('resolvePersonTab', () => {
  it('honors valid requested tab even when that tab has 0 items', () => {
    expect(resolvePersonTab('serie', 130, 6)).toBe('serie')
    expect(resolvePersonTab('film', 0, 6)).toBe('film')
  })

  it('falls back to defaultPersonTab when requested is missing or invalid', () => {
    expect(resolvePersonTab(null, 0, 6)).toBe('serie')
    expect(resolvePersonTab('other', 10, 2)).toBe('film')
  })
})
