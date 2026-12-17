import type { StreamCandidate } from '@shared/types'

export interface PreviousSourceRef {
  publisher?: string
  bingeGroup?: string
}
type StreamKey = Pick<StreamCandidate, 'publisher' | 'bingeGroup'>
type Stored = PreviousSourceRef & { updatedAt: number }

// Mirrors core/streams/labels normalizePublisher (core is outside the renderer tsconfig project).
export const normalizePublisher = (value?: string): string | undefined => value?.trim().toLowerCase() || undefined

const KEY = 'lestreaming:lastSeriesSource'
const MAX_SERIES = 200

export function extractPreviousSourceRef(stream: StreamKey): PreviousSourceRef | null {
  const publisher = normalizePublisher(stream.publisher)
  const bingeGroup = stream.bingeGroup?.trim() || undefined
  return publisher || bingeGroup ? { publisher, bingeGroup } : null
}

function readAll(): Record<string, Stored> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}
  } catch {
    return {}
  }
}

export function savePreviousSource(metaId: string, stream: StreamKey): void {
  if (!metaId) return
  const ref = extractPreviousSourceRef(stream)
  try {
    const all = readAll()
    if (ref) all[metaId] = { ...ref, updatedAt: Date.now() }
    else delete all[metaId] // a source without identity must not leave the stale previous one
    const keep = Object.entries(all).sort((a, b) => b[1].updatedAt - a[1].updatedAt).slice(0, MAX_SERIES)
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(keep)))
  } catch {
    // storage unavailable: preference is best-effort
  }
}

export function getPreviousSource(metaId: string): PreviousSourceRef | null {
  const hit = readAll()[metaId]
  return hit ? { publisher: hit.publisher, bingeGroup: hit.bingeGroup } : null
}

// Same torrent publisher only: a matching addon/bingeGroup alone never counts when the publisher is known.
export function matchesPreviousSource(stream: StreamKey, prev: PreviousSourceRef | null | undefined): boolean {
  if (!prev) return false
  if (prev.publisher) return normalizePublisher(stream.publisher) === normalizePublisher(prev.publisher)
  return Boolean(prev.bingeGroup && stream.bingeGroup === prev.bingeGroup)
}

export function prioritizePreviousSource<T extends StreamKey>(
  streams: T[],
  prev: PreviousSourceRef | null | undefined
): T[] {
  if (!prev || streams.length === 0) return streams
  return [...streams.filter((s) => matchesPreviousSource(s, prev)), ...streams.filter((s) => !matchesPreviousSource(s, prev))]
}
