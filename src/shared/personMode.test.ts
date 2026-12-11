import { describe, expect, it } from 'vitest'
import type { MetaPreview, PersonMatch } from './types'
import { isActorQuery } from './personMode'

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
