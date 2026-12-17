import type { LeApi } from '@shared/ipc'
import type { Episode, MetaPreview, PlayRequest, Rating, RatingScore, SetRatingInput } from '@shared/types'
import { MAX_SCORE, MIN_SCORE, roundRatingScore, SCORE_STEP } from '@shared/ratingScore'
import { getAutoplayStep } from '../player/playerLogic'

const scoreFormat = new Intl.NumberFormat('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const formatScore = (score: RatingScore): string => scoreFormat.format(score)
export const clampScore = (score: number): RatingScore => roundRatingScore(Math.max(MIN_SCORE, Math.min(MAX_SCORE, score)))
export const stepScore = (score: RatingScore, steps: number): RatingScore => clampScore(score + steps * SCORE_STEP)

export const HOLD_INITIAL_DELAY_MS = 320
export const HOLD_SLOW_INTERVAL_MS = 65
export const HOLD_FAST_INTERVAL_MS = 30
export const HOLD_ACCEL_AFTER_TICKS = 12

export function startHoldRepeat(onTick: () => boolean | void): () => void {
  if (onTick() === false) return () => {}
  let stopped = false
  let ticks = 0
  let timer: ReturnType<typeof globalThis.setTimeout> | null = null
  const stop = (): void => {
    stopped = true
    if (timer !== null) globalThis.clearTimeout(timer)
    timer = null
  }
  const repeat = (): void => {
    ticks++
    const more = onTick()
    if (stopped || more === false) return stop()
    timer = globalThis.setTimeout(repeat, ticks >= HOLD_ACCEL_AFTER_TICKS ? HOLD_FAST_INTERVAL_MS : HOLD_SLOW_INTERVAL_MS)
  }
  timer = globalThis.setTimeout(repeat, HOLD_INITIAL_DELAY_MS)
  return stop
}

export function scoreForKey(score: RatingScore, key: string): RatingScore | undefined {
  switch (key) {
    case 'ArrowRight': case 'ArrowUp': return stepScore(score, 1)
    case 'ArrowLeft': case 'ArrowDown': return stepScore(score, -1)
    case 'PageUp': return stepScore(score, 10)
    case 'PageDown': return stepScore(score, -10)
    case 'Home': return MIN_SCORE
    case 'End': return MAX_SCORE
    default: return undefined
  }
}

export function titleRatingInput(meta: MetaPreview, score: RatingScore | null): SetRatingInput {
  const { id, type, name, poster, background, year, rating, genres } = meta
  return { metaId: id, score, meta: { id, type, name, poster, background, year, rating, genres } }
}

export function episodeRatingInput(metaId: string, videoId: string, score: RatingScore | null, ep?: Pick<Episode, 'season' | 'episode'>): SetRatingInput {
  return { metaId, videoId, season: ep?.season, episode: ep?.episode, score }
}

type PlaybackIdentity = Pick<PlayRequest, 'metaId' | 'videoId' | 'type' | 'title'> & {
  episode?: Pick<Episode, 'season' | 'episode'>
}

export function playerRatingInput(session: PlaybackIdentity, score: RatingScore | null, meta?: MetaPreview): SetRatingInput {
  if (session.type === 'series') return episodeRatingInput(session.metaId, session.videoId, score, session.episode)
  return titleRatingInput(meta ?? { id: session.metaId, type: session.type, name: session.title }, score)
}

export async function saveRating(set: LeApi['librarySetRating'], input: SetRatingInput): Promise<{ ok: true; rating: Rating | null } | { ok: false }> {
  try {
    return { ok: true, rating: await set(input) }
  } catch {
    return { ok: false }
  }
}

export function ratedTitles(ratings: readonly Rating[]): Rating[] {
  return ratings.filter((r) => r.kind === 'title').sort((a, b) => b.score - a.score || b.ratedAt - a.ratedAt)
}

export function ratingPromptVisible(status: string, showNext: boolean, dismissed: boolean): boolean {
  return !dismissed && (showNext || status === 'ended')
}

export interface RatingInteractionState {
  pointer: boolean
  focus: boolean
  saving: boolean
  dirty?: boolean
}

export function isRatingActive(state: RatingInteractionState): boolean {
  return state.pointer || state.focus || state.saving || Boolean(state.dirty)
}

export function stepRatingAutoplay(input: Parameters<typeof getAutoplayStep>[0], ratingActive: boolean): ReturnType<typeof getAutoplayStep> {
  const step = getAutoplayStep(input)
  return ratingActive && (step === 'tick' || step === 'play') ? 'wait' : step
}
