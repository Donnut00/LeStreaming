import type { MetaPreview } from '@shared/types'
import { array, number, object, text, tmdbPreview } from './domain'

export const MAX_PERSON_MEDIA = 300

const EXCLUDED_TV_GENRES = new Set([10763, 10764, 10767]) // News, Reality, Talk
const DOCUMENTARY_GENRE_ID = 99
const SELF_CHARACTER_RE = /^(self|himself|herself|themselves|se stesso|sé stesso|narrator?|narratore)\b/i
const VOICE_TAG_RE = /\(voice\)/i
const VOICE_SELF_OR_HOST_RE = /\b(self|himself|herself|themselves|se stesso|sé stesso|host|narrator?|narratore|guest|presenter)\b/i
const AWARDS_TITLE_RE = /academy awards|oscars|golden globe|emmy|tony awards|saturday night live/i

interface RankedPreview {
  preview: MetaPreview
  voteCount: number
  year: number
  popularity: number
}

function isExcludedCredit(raw: Record<string, unknown>, mediaType: 'movie' | 'tv', title: string): boolean {
  if (AWARDS_TITLE_RE.test(title)) return true

  const character = text(raw.character) ?? ''
  const isSelfRole = SELF_CHARACTER_RE.test(character)
  if (isSelfRole) return true

  if (VOICE_TAG_RE.test(character) && VOICE_SELF_OR_HOST_RE.test(character)) {
    return true
  }

  const genreIds = array(raw.genre_ids)
    .map(number)
    .filter((id): id is number => id !== undefined)

  if (mediaType === 'tv' && genreIds.some((id) => EXCLUDED_TV_GENRES.has(id))) {
    return true
  }

  if (mediaType === 'movie' && genreIds.includes(DOCUMENTARY_GENRE_ID) && isSelfRole) {
    return true
  }

  return false
}

function compareCredits(a: RankedPreview, b: RankedPreview): number {
  return b.voteCount - a.voteCount || b.year - a.year || b.popularity - a.popularity
}

export function filterAndSortPersonCredits(cast: unknown[]): { movies: MetaPreview[]; series: MetaPreview[] } {
  const movies = new Map<string, RankedPreview>()
  const series = new Map<string, RankedPreview>()

  for (const entry of cast) {
    const raw = object(entry)
    const mt = raw.media_type
    if (mt !== 'movie' && mt !== 'tv') continue

    const mediaType = mt === 'tv' ? 'series' : 'movie'
    const preview = tmdbPreview(raw, mediaType)
    if (!preview) continue

    if (isExcludedCredit(raw, mt, preview.name)) continue

    const target = mediaType === 'movie' ? movies : series
    const ranked: RankedPreview = {
      preview,
      voteCount: number(raw.vote_count) ?? 0,
      year: preview.year ?? 0,
      popularity: number(raw.popularity) ?? 0
    }

    const existing = target.get(preview.id)
    if (!existing || compareCredits(ranked, existing) < 0) {
      target.set(preview.id, ranked)
    }
  }

  return {
    movies: [...movies.values()].sort(compareCredits).slice(0, MAX_PERSON_MEDIA).map((r) => r.preview),
    series: [...series.values()].sort(compareCredits).slice(0, MAX_PERSON_MEDIA).map((r) => r.preview)
  }
}
