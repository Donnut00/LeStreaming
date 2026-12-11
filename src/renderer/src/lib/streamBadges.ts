import type { StreamCandidate } from '@shared/types'
import { formatSize } from './format'
import { languageNames } from './languages'

export type BadgeTone = 'quality' | 'hdr' | 'remux' | 'info' | 'ready' | 'uncached' | 'lang'

export interface StreamBadge {
  key: string
  label: string
  tone: BadgeTone
}

/** Friendly badges for a stream (shown in the "Scegli fonte" list). */
export function streamBadges(s: StreamCandidate): StreamBadge[] {
  const out: StreamBadge[] = []
  if (s.cached) out.push({ key: 'cached', label: 'Pronto subito', tone: 'ready' })
  if (s.resolution === '2160p') out.push({ key: 'res', label: '4K', tone: 'quality' })
  else if (s.resolution === '1080p') out.push({ key: 'res', label: 'Full HD', tone: 'quality' })
  else if (s.resolution === '720p') out.push({ key: 'res', label: 'HD', tone: 'quality' })
  else if (s.resolution === 'sd') out.push({ key: 'res', label: 'Qualità base', tone: 'quality' })
  if (s.hdr === 'DV') out.push({ key: 'hdr', label: 'Dolby Vision', tone: 'hdr' })
  else if (s.hdr === 'HDR10+') out.push({ key: 'hdr', label: 'HDR10+', tone: 'hdr' })
  else if (s.hdr === 'HDR') out.push({ key: 'hdr', label: 'HDR', tone: 'hdr' })
  if (s.remux) out.push({ key: 'remux', label: 'REMUX', tone: 'remux' })
  const size = formatSize(s.sizeBytes)
  if (size) out.push({ key: 'size', label: size, tone: 'info' })
  for (const l of languageNames(s.languages)) out.push({ key: `lang-${l}`, label: l, tone: 'lang' })
  return out
}

/** Appends incoming streams while deduplicating by URL (preserving first seen). */
export function mergeUniqueStreams(
  existing: readonly StreamCandidate[],
  incoming: readonly StreamCandidate[]
): StreamCandidate[] {
  if (incoming.length === 0) return [...existing]
  const seen = new Set(existing.map((s) => s.url))
  const out = [...existing]
  for (const s of incoming) {
    if (!s.url || seen.has(s.url)) continue
    seen.add(s.url)
    out.push(s)
  }
  return out
}
