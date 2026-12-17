import type { RatingScore } from './types'

export const MIN_SCORE = 1
export const MAX_SCORE = 10
export const DEFAULT_SCORE = 7
export const SCORE_STEP = 0.01

export function isRatingScoreInRange(score: unknown): score is RatingScore {
  return typeof score === 'number' && Number.isFinite(score) && score >= MIN_SCORE && score <= MAX_SCORE
}

export function roundRatingScore(score: number): RatingScore {
  return Math.round((score + Math.sign(score) * 1e-11) * 100) / 100
}
