import type { StreamCandidate } from '@shared/types'

export function pickMostSimilarStream(candidates: StreamCandidate[], reference: StreamCandidate): StreamCandidate | null {
  const valid = candidates.filter((s) => Boolean(s.url?.trim()))
  if (valid.length === 0) return null
  const pool = valid.some((s) => s.cached) ? valid.filter((s) => s.cached) : valid
  const resolutions = ['sd', '720p', '1080p', '2160p']
  const normalize = (s?: string): string => s?.trim().toLowerCase() ?? ''
  let best: StreamCandidate | null = null
  let bestScore = -1
  for (const candidate of pool) {
    let score = 0
    if (normalize(candidate.publisher) && normalize(candidate.publisher) === normalize(reference.publisher)) score += 100
    if (candidate.bingeGroup?.trim() && candidate.bingeGroup.trim() === reference.bingeGroup?.trim()) score += 90
    if (normalize(candidate.addonName) && normalize(candidate.addonName) === normalize(reference.addonName)) score += 40
    const a = resolutions.indexOf(candidate.resolution)
    const b = resolutions.indexOf(reference.resolution)
    if (a >= 0 && b >= 0) score += a === b ? 30 : Math.max(0, 20 - 8 * Math.abs(a - b))
    const languages = new Set(candidate.languages)
    const refLanguages = new Set(reference.languages)
    const intersection = [...languages].filter((language) => refLanguages.has(language)).length
    if (intersection) {
      score += 20 + Math.round(15 * intersection / new Set([...languages, ...refLanguages]).size)
      if (languages.has('ita') && refLanguages.has('ita')) score += 10
    }
    if (candidate.hdr === reference.hdr) score += 6
    if (candidate.remux === reference.remux) score += 8
    if (candidate.codec && candidate.codec === reference.codec) score += 6
    if (candidate.audio && candidate.audio === reference.audio) score += 4
    if (score > bestScore) { best = candidate; bestScore = score }
  }
  return best
}
