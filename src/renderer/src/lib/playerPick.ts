import type { PlayerEndedEvent } from '@shared/ipc'
import type { MediaType } from '@shared/types'

/** Builds the detail route with `?pick=` when playback ends with an error so the user can pick another source. */
export function pickDetailPath(
  ev: Pick<PlayerEndedEvent, 'reason' | 'metaId' | 'videoId'>,
  currentPathname: string
): string | null {
  if (ev.reason !== 'error' || !ev.metaId) return null
  const match = currentPathname.match(new RegExp('^/detail/(movie|series)/([^/?#]+)'))
  let type: MediaType = ev.videoId !== ev.metaId ? 'series' : 'movie'
  if (match) {
    try {
      if (decodeURIComponent(match[2]) === ev.metaId) {
        type = match[1] as MediaType
      }
    } catch {
      /* ignore malformed URI segment */
    }
  }
  return `/detail/${type}/${encodeURIComponent(ev.metaId)}?pick=${encodeURIComponent(ev.videoId)}`
}
