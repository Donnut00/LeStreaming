import type { StreamCandidate } from '@shared/types'
import { formatSize } from './format'
import { languageNames } from './languages'

export type BadgeTone = 'quality' | 'hdr' | 'remux' | 'info' | 'ready' | 'uncached' | 'lang'
  | 'previous' | 'comp-best' | 'comp-good' | 'comp-mid' | 'comp-low' | 'sub'

export interface StreamBadge {
  key: string
  label: string
  tone: BadgeTone
  title?: string
}

export function estimateBitrateMbps(sizeBytes?: number, runtimeMin?: number): number | undefined {
  if (sizeBytes === undefined || runtimeMin === undefined || !Number.isFinite(sizeBytes) || !Number.isFinite(runtimeMin) || sizeBytes <= 0 || runtimeMin <= 0) return undefined
  return (sizeBytes * 8) / (runtimeMin * 60 * 1_000_000)
}

export function formatBitrate(mbps: number, estimated: boolean): string {
  const prefix = estimated ? '~' : ''
  return mbps >= 1 ? `${prefix}${mbps.toFixed(1)} Mbps` : `${prefix}${Math.round(mbps * 1000)} kbps`
}

export function compressionBadge(s: StreamCandidate): StreamBadge | null {
  const key = 'compression'
  if (s.lowQualitySource) return { key, label: `${s.lowQualitySource} · Bassa`, tone: 'comp-low', title: 'Sorgente a bassa qualità' }
  const codec = s.codec === 'AVC' ? 'H.264' : s.codec
  if (s.remux) return { key, label: codec ? `Remux ${codec} · Lossless` : 'Remux · Lossless', tone: 'comp-best', title: 'Senza ricompressione lossy (Remux)' }
  const name = `${codec}${s.bitDepth === 10 ? ' 10-bit' : ''}`
  if (s.codec === 'AV1') return { key, label: `${name} · Ottima`, tone: 'comp-best', title: 'Compressione ad altissima efficienza (AV1)' }
  if (s.codec === 'HEVC') return { key, label: `${name} · Ottima`, tone: 'comp-best', title: 'Compressione ad alta efficienza (HEVC / H.265)' }
  if (s.codec === 'VP9') return { key, label: `${name} · Buona`, tone: 'comp-good', title: 'Buona efficienza di compressione (VP9)' }
  if (s.codec === 'AVC') return { key, label: `${name} · Media`, tone: 'comp-mid', title: 'Compressione standard (H.264 / AVC)' }
  if (s.codec && ['XviD', 'MPEG-2', 'VC-1'].includes(s.codec)) return { key, label: `${s.codec} · Bassa`, tone: 'comp-low', title: 'Codec datato con bassa efficienza di compressione' }
  return null
}

export function embeddedSubsBadge(s: StreamCandidate): StreamBadge | null {
  if (!s.embeddedSubs?.length) return null
  const langs = s.embeddedSubs.filter((lang) => lang !== 'SUB' && lang !== 'MULTI')
  const hasMulti = s.embeddedSubs.includes('MULTI')
  let label = 'Sub integrati'
  if (hasMulti) label += langs.length ? `: Multi (${langs.slice(0, 2).join(', ')})` : ': Multi'
  else if (langs.length) label += `: ${langs.slice(0, 3).join(', ')}${langs.length > 3 ? ` +${langs.length - 3}` : ''}`
  return { key: 'subs', label, tone: 'sub', title: langs.length ? langs.join(', ') : 'Sottotitoli integrati nel file' }
}

/** Friendly badges for a stream (shown in the "Scegli fonte" list). */
export function streamBadges(s: StreamCandidate, options?: { runtimeMin?: number }): StreamBadge[] {
  const out: StreamBadge[] = []
  if (s.cached) out.push({ key: 'cached', label: 'Pronto subito', tone: 'ready' })
  if (s.resolution === '2160p') out.push({ key: 'res', label: '4K', tone: 'quality' })
  else if (s.resolution === '1080p') out.push({ key: 'res', label: 'Full HD', tone: 'quality' })
  else if (s.resolution === '720p') out.push({ key: 'res', label: 'HD', tone: 'quality' })
  else if (s.resolution === 'sd') out.push({ key: 'res', label: 'Qualità base', tone: 'quality' })
  if (s.hdr === 'DV') out.push({ key: 'hdr', label: 'Dolby Vision', tone: 'hdr' })
  else if (s.hdr === 'HDR10+') out.push({ key: 'hdr', label: 'HDR10+', tone: 'hdr' })
  else if (s.hdr === 'HDR') out.push({ key: 'hdr', label: 'HDR', tone: 'hdr' })
  const compression = compressionBadge(s)
  if (compression) out.push(compression)
  const bitrate = s.bitrateMbps ?? estimateBitrateMbps(s.sizeBytes, options?.runtimeMin)
  if (bitrate !== undefined) out.push({ key: 'bitrate', label: formatBitrate(bitrate, s.bitrateMbps === undefined), tone: 'info' })
  const size = formatSize(s.sizeBytes)
  if (size) out.push({ key: 'size', label: size, tone: 'info' })
  const subs = embeddedSubsBadge(s)
  if (subs) out.push(subs)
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
