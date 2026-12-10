import type { StreamsPartialEvent } from '@shared/ipc'

let fallbackSeq = 0

/** Generates a unique request id for each stream search invocation. */
export function createStreamRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  fallbackSeq += 1
  return `stream-${Date.now()}-${fallbackSeq}`
}

/** Matches a partial stream event to the active search; falls back to videoId when requestId is absent. */
export function matchesStreamPartial(
  event: Pick<StreamsPartialEvent, 'videoId' | 'requestId'>,
  targetVideoId: string,
  requestId: string
): boolean {
  if (event.videoId !== targetVideoId) return false
  if (event.requestId !== undefined) return event.requestId === requestId
  return true
}
