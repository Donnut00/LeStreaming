import type { LeApi } from '@shared/ipc'
import type { Episode, MetaPreview, PlayRequest, Rating, RatingStars, SetRatingInput } from '@shared/types'
import { getAutoplayStep } from '../player/playerLogic'

export function titleRatingInput(meta: MetaPreview, stars: RatingStars | null): SetRatingInput {
  const { id, type, name, poster, background, year, rating, genres } = meta
  return { metaId: id, stars, meta: { id, type, name, poster, background, year, rating, genres } }
}

export function episodeRatingInput(metaId: string, videoId: string, stars: RatingStars | null, ep?: Pick<Episode, 'season' | 'episode'>): SetRatingInput {
  return { metaId, videoId, season: ep?.season, episode: ep?.episode, stars }
}

type PlaybackIdentity = Pick<PlayRequest, 'metaId' | 'videoId' | 'type' | 'title'> & {
  episode?: Pick<Episode, 'season' | 'episode'>
}

export function playerRatingInput(session: PlaybackIdentity, stars: RatingStars | null, meta?: MetaPreview): SetRatingInput {
  if (session.type === 'series') return episodeRatingInput(session.metaId, session.videoId, stars, session.episode)
  return titleRatingInput(meta ?? { id: session.metaId, type: session.type, name: session.title }, stars)
}

export async function saveRating(set: LeApi['librarySetRating'], input: SetRatingInput): Promise<{ ok: true; rating: Rating | null } | { ok: false }> {
  try {
    return { ok: true, rating: await set(input) }
  } catch {
    return { ok: false }
  }
}

export function ratedTitles(ratings: readonly Rating[]): Rating[] {
  return ratings.filter((r) => r.kind === 'title').sort((a, b) => b.stars - a.stars || b.ratedAt - a.ratedAt)
}

export function ratingPromptVisible(status: string, showNext: boolean, dismissed: boolean): boolean {
  return !dismissed && (showNext || status === 'ended')
}

export function stepRatingAutoplay(input: Parameters<typeof getAutoplayStep>[0], ratingActive: boolean): ReturnType<typeof getAutoplayStep> {
  const step = getAutoplayStep(input)
  return ratingActive && (step === 'tick' || step === 'play') ? 'wait' : step
}
