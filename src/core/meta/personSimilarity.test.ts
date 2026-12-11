import { expect, it } from 'vitest'
import { PERSON_SIMILARITY_THRESHOLD, personNameSimilarity, personQueryVariants } from './personSimilarity'

it('scores misspelled and accented performer names at or above threshold', () => {
  const cases: Array<[string, string]> = [
    ['Leonardo Di Capri', 'Leonardo DiCaprio'],
    ['leonard dicaprio', 'Leonardo DiCaprio'],
    ['Brad Pit', 'Brad Pitt'],
    ['Scarlet Johanson', 'Scarlett Johansson'],
    ['penelope cruz', 'Penélope Cruz'],
    ['timothee chalamet', 'Timothée Chalamet'],
    ['DiCaprio Leonardo', 'Leonardo DiCaprio']
  ]
  for (const [query, candidate] of cases) {
    expect(personNameSimilarity(query, candidate), `${query} vs ${candidate}`).toBeGreaterThanOrEqual(PERSON_SIMILARITY_THRESHOLD)
  }
  expect(personNameSimilarity('Leonardo DiCaprio', 'Leonardo DiCaprio')).toBe(1)
})

it('rejects unrelated performers and mismatched surnames below threshold', () => {
  const negatives: Array<[string, string]> = [
    ['Tom Hanks', 'Leonardo DiCaprio'],
    ['Brad Pitt', 'Bradley Cooper'],
    ['Chris Evans', 'Chris Hemsworth'],
    ['inception', 'Leonardo DiCaprio'],
    ['', 'Brad Pitt']
  ]
  for (const [query, candidate] of negatives) {
    expect(personNameSimilarity(query, candidate), `${query} vs ${candidate}`).toBeLessThan(PERSON_SIMILARITY_THRESHOLD)
  }
})

it('generates bounded typo-tolerant query variants (max 4)', () => {
  const multi = personQueryVariants('Leonardo Di Capri')
  expect(multi[0]).toBe('Leonardo Di Capri')
  expect(multi.length).toBeLessThanOrEqual(4)
  expect(multi).toContain('Leonardo')
  expect(multi).toContain('Capri')

  const single = personQueryVariants('Dicaprio')
  expect(single[0]).toBe('Dicaprio')
  expect(single.length).toBeGreaterThanOrEqual(2)
  expect(single.length).toBeLessThanOrEqual(4)
})
