import { Film, Loader2, Play, X } from 'lucide-react'
import type { Episode } from '@shared/types'
import { formatEpisodeSubtitle } from '../playerLogic'
import { playerStrings } from '../strings'

interface NextEpisodeCardProps {
  episode: Episode
  countdownSec: number | null
  loading: boolean
  /** Italian error shown when the next episode could not be resolved (autoplay is stopped). */
  error?: string | null
  onPlayNow: () => void
  onCancel: () => void
}

export function NextEpisodeCard({
  episode,
  countdownSec,
  loading,
  error,
  onPlayNow,
  onCancel
}: NextEpisodeCardProps): JSX.Element {
  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className="absolute bottom-32 right-8 z-20 flex w-[410px] max-w-[90vw] flex-col gap-4 rounded-2xl border border-white/20 bg-[#12121a]/95 p-5 text-white shadow-2xl backdrop-blur-xl"
    >
      <div className="flex items-center justify-between">
        <span className="text-base font-bold uppercase tracking-wider text-accent">
          {playerStrings.nextEpisodeHeading}
        </span>
        <button
          type="button"
          onClick={onCancel}
          aria-label={playerStrings.cancel}
          className="flex h-12 w-12 items-center justify-center rounded-full text-white/70 hover:bg-white/15 hover:text-white"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="flex gap-4">
        <div className="h-20 w-32 shrink-0 overflow-hidden rounded-xl bg-white/10">
          {episode.thumbnail ? (
            <img
              src={episode.thumbnail}
              alt={episode.title}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-white/40">
              <Film className="h-7 w-7" />
            </div>
          )}
        </div>
        <div className="flex min-w-0 flex-1 flex-col justify-center">
          <div className="line-clamp-2 text-base font-bold">
            {formatEpisodeSubtitle(episode)}
          </div>
          {error && !loading && (
            <div role="alert" className="mt-1 text-base font-semibold text-red-300">
              {error}
            </div>
          )}
          {countdownSec !== null && !loading && !error && (
            <div className="mt-1 text-base text-white/75">
              {playerStrings.startingIn(countdownSec)}
            </div>
          )}
        </div>
      </div>

      <div className="flex gap-3">
        <button
          type="button"
          disabled={loading}
          onClick={onPlayNow}
          className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-accent px-4 py-3 text-base font-bold text-white transition hover:bg-accent-hover disabled:opacity-70"
        >
          {loading ? (
            <>
              <Loader2 className="h-5 w-5 animate-spin" />
              {playerStrings.resolvingStream}
            </>
          ) : (
            <>
              <Play className="h-5 w-5 fill-white" />
              {playerStrings.playNow}
            </>
          )}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-xl bg-white/15 px-4 py-3 text-base font-semibold text-white transition hover:bg-white/25"
        >
          {playerStrings.cancel}
        </button>
      </div>
    </div>
  )
}
