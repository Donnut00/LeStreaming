import type { PersonMatch } from './types'

const ACTOR_SIMILARITY_THRESHOLD = 0.85
const DOMINATING_POPULARITY = 15

/**
 * Returns true when the search query clearly targets a specific actor/person:
 * the top match has credits, similarity >= 0.85, and either works in Acting
 * or strongly dominates popularity over other matches.
 */
export function isActorQuery(people: PersonMatch[]): boolean {
  if (people.length === 0) return false
  const best = people[0]
  if (best.movies.length + best.series.length === 0) return false
  if (best.similarity < ACTOR_SIMILARITY_THRESHOLD) return false
  if (best.department === 'Acting') return true
  const pop = best.popularity ?? 0
  const secondPop = people[1]?.popularity ?? 0
  return pop >= DOMINATING_POPULARITY && (people.length === 1 || pop >= secondPop * 2)
}

export type PersonMediaTab = 'film' | 'serie'

export function defaultPersonTab(moviesCount: number, _seriesCount: number): PersonMediaTab {
  return moviesCount > 0 ? 'film' : 'serie'
}

export function resolvePersonTab(
  requested: string | null | undefined,
  moviesCount: number,
  seriesCount: number
): PersonMediaTab {
  if (requested === 'film' || requested === 'serie') return requested
  return defaultPersonTab(moviesCount, seriesCount)
}
