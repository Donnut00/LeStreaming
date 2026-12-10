import { useMemo, useState } from 'react'
import { Check, Image as ImageIcon, Play } from 'lucide-react'
import { it } from '@shared/i18n/it'
import type { Episode, Progress } from '@shared/types'
import { formatDate, formatRuntime, percent } from '../../lib/format'
import { isReleased, resumePosition } from '../../lib/episodes'
import { ProgressBar } from '../../components/ui/ProgressBar'

interface Props {
  episodes: Episode[]
  watchedIds: ReadonlySet<string>
  progress: Progress[]
  onPlay: (ep: Episode) => void
  onToggleWatched: (ep: Episode, watched: boolean) => void
}

function Still({ src }: { src?: string }): JSX.Element {
  const [broken, setBroken] = useState(false)
  if (!src || broken) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-surface-2 to-surface text-text-muted">
        <ImageIcon className="h-10 w-10" />
      </div>
    )
  }
  return <img src={src} alt="" loading="lazy" onError={() => setBroken(true)} className="h-full w-full object-cover" />
}

export function EpisodeList({ episodes, watchedIds, progress, onPlay, onToggleWatched }: Props): JSX.Element {
  const progressById = useMemo(() => new Map(progress.map((p) => [p.videoId, p])), [progress])
  const now = Date.now()
  return (
    <ul className="flex flex-col gap-3">
      {episodes.map((ep) => {
        const released = isReleased(ep, now)
        const watched = watchedIds.has(ep.id)
        const p = progressById.get(ep.id)
        const pct = !watched && p && resumePosition(p) > 0 ? percent(p.positionSec, p.durationSec) : 0
        return (
          <li
            key={ep.id}
            className={`flex items-stretch gap-5 rounded-2xl bg-surface p-4 ${released ? '' : 'opacity-45'}`}
          >
            <button
              type="button"
              disabled={!released}
              onClick={() => onPlay(ep)}
              aria-label={`${it.common.play} ${it.detail.episode(ep.episode)}`}
              className="group relative aspect-video w-60 shrink-0 overflow-hidden rounded-xl bg-surface-2 disabled:cursor-not-allowed"
            >
              <Still src={ep.thumbnail} />
              {released && (
                <span className="absolute inset-0 flex items-center justify-center bg-black/0 opacity-0 transition group-hover:bg-black/50 group-hover:opacity-100 group-focus-visible:bg-black/50 group-focus-visible:opacity-100">
                  <Play className="h-14 w-14 fill-white text-white" />
                </span>
              )}
              {pct > 0 && (
                <ProgressBar
                  value={pct}
                  label={`Avanzamento ${it.detail.episode(ep.episode)}`}
                  className="absolute inset-x-0 bottom-0 rounded-none"
                />
              )}
            </button>

            <div className="flex min-w-0 flex-1 flex-col justify-center gap-1">
              <div className="flex flex-wrap items-center gap-x-3 text-xl font-bold">
                <span>{it.detail.episode(ep.episode)} · {ep.title}</span>
                {watched && (
                  <span className="flex items-center gap-1 rounded-lg bg-good/20 px-2 py-0.5 text-base font-semibold text-good">
                    <Check className="h-4 w-4" strokeWidth={3} /> {it.detail.watchedBadge}
                  </span>
                )}
              </div>
              <div className="text-base text-text-muted">
                {[formatRuntime(ep.runtimeMin), released ? formatDate(ep.released) : it.detail.notReleased(formatDate(ep.released))]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
              {ep.overview && <p className="line-clamp-2 text-base leading-relaxed text-text-primary/80">{ep.overview}</p>}
            </div>

            <button
              type="button"
              disabled={!released}
              onClick={() => onToggleWatched(ep, !watched)}
              aria-pressed={watched}
              aria-label={watched ? it.common.markUnwatched : it.common.markWatched}
              title={watched ? it.common.markUnwatched : it.common.markWatched}
              className={`flex h-14 w-14 shrink-0 items-center justify-center self-center rounded-full border-2 transition disabled:cursor-not-allowed ${
                watched ? 'border-good bg-good text-black' : 'border-white/30 text-text-muted hover:border-white hover:text-white'
              }`}
            >
              <Check className="h-7 w-7" strokeWidth={3} />
            </button>
          </li>
        )
      })}
    </ul>
  )
}
