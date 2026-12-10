import { Film, Loader2, Play, X } from 'lucide-react'
import type { Episode } from '@shared/types'
import { formatEpisodeSubtitle } from '../playerLogic'
import { playerStrings } from '../strings'

interface NextEpisodeCardProps {
  episode: Episode
  countdownSec: number | null
  loading: boolean
  error?: string | null
  onPlayNow: () => void
  onCancel: () => void
}

export function NextEpisodeCard({ episode, countdownSec, loading, error, onPlayNow, onCancel }: NextEpisodeCardProps): JSX.Element {
  return (
    <section className="flex w-[352px] max-w-[calc(100vw-48px)] flex-col gap-[8px] rounded-xl border border-[var(--border-strong)] bg-surface p-[12px] shadow-[0_16px_40px_rgba(0,0,0,.6)]">
      <header className="flex items-center justify-between">
        <h2 className="font-semibold">{playerStrings.nextEpisodeHeading}</h2>
        <button type="button" onClick={onCancel} aria-label={playerStrings.cancel} title={playerStrings.cancel} className="player-button"><X /></button>
      </header>
      <div className="flex items-center gap-[8px]">
        <div className="grid h-[54px] w-[96px] shrink-0 place-items-center overflow-hidden rounded-md bg-surface-2 text-[var(--text-muted)]">
          {episode.thumbnail ? <img src={episode.thumbnail} alt="" className="size-full object-cover" /> : <Film className="size-[24px]" aria-hidden="true" />}
        </div>
        <div className="min-w-0 leading-snug">
          <div className="line-clamp-2 font-semibold">{formatEpisodeSubtitle(episode)}</div>
          {error && !loading && <div role="alert" className="player-meta !text-[var(--state-danger)]">{error}</div>}
          {countdownSec !== null && !loading && !error && <div className="player-meta tabular-nums">{playerStrings.startingIn(countdownSec)}</div>}
        </div>
      </div>
      <div className="flex flex-wrap gap-[8px]">
        <button type="button" disabled={loading} onClick={onPlayNow} className="player-button player-primary flex-1">
          {loading ? <Loader2 className="motion-safe:animate-spin" aria-hidden="true" /> : <Play aria-hidden="true" />}
          {loading ? playerStrings.resolvingStream : playerStrings.playNow}
        </button>
        <button type="button" onClick={onCancel} className="player-button player-secondary">{playerStrings.cancel}</button>
      </div>
    </section>
  )
}
