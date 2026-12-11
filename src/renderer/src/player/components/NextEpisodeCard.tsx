import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Film, Loader2, Play, X } from 'lucide-react'
import { it } from '@shared/i18n/it'
import type { Episode, PlayRequest, RatingScore } from '@shared/types'
import { ScoreRating } from '../../components/ui/ScoreRating'
import { useAsync } from '../../hooks/useAsync'
import { formatScore, isRatingActive, playerRatingInput, saveRating } from '../../lib/ratings'
import { toast } from '../../store/toastStore'
import { formatEpisodeSubtitle } from '../playerLogic'
import { playerStrings } from '../strings'

interface NextEpisodeCardProps {
  episode: Episode | null
  rating: ReactNode
  ratingActive: boolean
  countdownSec: number | null
  loading: boolean
  error?: string | null
  onPlayNow: () => void
  onCancel: () => void
}

export function NextEpisodeCard({ episode, rating, ratingActive, countdownSec, loading, error, onPlayNow, onCancel }: NextEpisodeCardProps): JSX.Element {
  const closeLabel = episode ? playerStrings.cancel : playerStrings.close
  return (
    <section className="relative flex w-[352px] max-w-[calc(100vw-48px)] flex-col gap-[8px] rounded-xl border border-line-strong bg-panel p-[12px] shadow-[0_16px_40px_rgba(0,0,0,.6)]">
      <button type="button" onClick={onCancel} aria-label={closeLabel} title={closeLabel} className="player-button !absolute right-[8px] top-[8px]"><X aria-hidden="true" /></button>
      {episode ? (
        <>
          <h2 className="min-h-[40px] pr-[48px] pt-[6px] text-balance font-semibold">{playerStrings.nextEpisodeHeading}</h2>
          <div className="flex items-center gap-[8px]">
            <div className="grid h-[54px] w-[96px] shrink-0 place-items-center overflow-hidden rounded-md bg-elevated text-ink-muted">
              {episode.thumbnail ? <img src={episode.thumbnail} alt="" width={96} height={54} className="size-full object-cover" /> : <Film className="size-[24px]" aria-hidden="true" />}
            </div>
            <div className="min-w-0 leading-snug">
              <div className="line-clamp-2 break-words font-semibold">{formatEpisodeSubtitle(episode)}</div>
              {error && !loading && <div role="alert" className="player-meta !text-semantic-danger">{error}</div>}
              {countdownSec !== null && !loading && !error && (
                <div className="player-meta tabular-nums">{ratingActive ? playerStrings.ratingAutoplayPaused : playerStrings.startingIn(countdownSec)}</div>
              )}
            </div>
          </div>
        </>
      ) : null}
      {rating && <div className={episode ? 'border-t border-line pt-[8px]' : '[&_h2]:min-h-[40px] [&_h2]:pr-[44px] [&_h2]:pt-[6px]'}>{rating}</div>}
      {episode && (
        <div className="flex flex-wrap gap-[8px]">
          <button type="button" disabled={loading} onClick={onPlayNow} className="player-button player-primary flex-1">
            {loading ? <Loader2 className="motion-safe:animate-spin" aria-hidden="true" /> : <Play aria-hidden="true" />}
            {loading ? playerStrings.resolvingStream : playerStrings.playNow}
          </button>
          <button type="button" onClick={onCancel} className="player-button player-secondary">{playerStrings.cancel}</button>
        </div>
      )}
    </section>
  )
}

export function PlaybackRating({ session, onActiveChange }: {
  session: PlayRequest
  onActiveChange: (active: boolean) => void
}): JSX.Element {
  const q = useAsync(() => window.api.libraryGetRatings(session.metaId), [session.metaId], ['library:changed'])
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const active = useRef({ pointer: false, focus: false, saving: false, dirty: false })
  const isMovie = session.type === 'movie'
  const label = isMovie ? playerStrings.rateMovie : playerStrings.rateEpisode
  const value = q.data?.find((r) => isMovie ? r.kind === 'title' : r.kind === 'episode' && r.id === session.videoId)?.score ?? null

  const interact = useCallback((kind: keyof typeof active.current, flag: boolean): void => {
    if (active.current[kind] === flag) return
    active.current[kind] = flag
    onActiveChange(isRatingActive(active.current))
  }, [onActiveChange])
  const handleDirtyChange = useCallback((dirty: boolean): void => interact('dirty', dirty), [interact])
  useEffect(() => () => {
    // A discarded card must not hold or resume autoplay for a newer session.
    active.current = { pointer: false, focus: false, saving: false, dirty: false }
    onActiveChange(false)
  }, [onActiveChange])

  const rate = async (score: RatingScore): Promise<void> => {
    if (active.current.saving) return
    interact('saving', true)
    setBusy(true)
    let input = playerRatingInput(session, score)
    if (isMovie) {
      const meta = await window.api.metaGet('movie', session.metaId).catch(() => null)
      if (meta) input = playerRatingInput(session, score, meta)
    }
    const result = await saveRating(window.api.librarySetRating, input)
    if (result.ok) {
      setMessage(it.ratings.savedScore(formatScore(result.rating?.score ?? score)))
      q.reload()
      // Saving ends this interaction without moving keyboard focus.
      interact('pointer', false)
      interact('focus', false)
      interact('dirty', false)
    } else {
      toast.error(it.ratings.saveFailed)
    }
    setBusy(false)
    interact('saving', false)
  }

  return (
    <div className="min-w-0">
      <h2 className="px-1 text-balance font-semibold leading-tight">{label}</h2>
      <div className="min-w-0"
        onPointerDown={() => interact('pointer', true)}
        onPointerUp={() => interact('pointer', false)}
        onPointerLeave={() => interact('pointer', false)}
        onPointerCancel={() => interact('pointer', false)}
        onFocus={(e) => { if (e.target.matches(':focus-visible')) interact('focus', true) }}
        onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) interact('focus', false) }}>
        <ScoreRating value={value} label={label} compact busy={busy} onDirtyChange={handleDirtyChange} onSave={(score) => void rate(score)} />
      </div>
      <p className="sr-only" role="status" aria-live="polite">{message}</p>
    </div>
  )
}
