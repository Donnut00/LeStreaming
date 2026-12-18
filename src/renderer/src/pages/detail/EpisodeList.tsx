import { useMemo, useState } from 'react'
import { Check, CheckSquare, Ellipsis, Image as ImageIcon, Play, RotateCcw, Square, X } from 'lucide-react'
import { it } from '@shared/i18n/it'
import type { Episode, Progress, RatingScore } from '@shared/types'
import { formatDate, formatRuntime, percent } from '../../lib/format'
import { isReleased, resumePosition } from '../../lib/episodes'
import { Badge } from '../../components/ui/Badge'
import { ProgressBar } from '../../components/ui/ProgressBar'
import { useContextMenu, type ContextMenuSection } from '../../components/ui/ContextMenu'
import { ScoreRating, RatingBadge } from '../../components/ui/ScoreRating'

interface Props {
  episodes: Episode[]
  watchedIds: ReadonlySet<string>
  progress: Progress[]
  ratings: ReadonlyMap<string, RatingScore>
  onRate: (ep: Episode, score: RatingScore | null) => Promise<boolean>
  onPlay: (ep: Episode) => void
  onToggleWatched: (ep: Episode, watched: boolean) => void
  selectionMode?: boolean
  selectedIds?: ReadonlySet<string>
  onToggleSelect?: (ep: Episode) => void
}

function Still({ src }: { src?: string }): JSX.Element {
  const [broken, setBroken] = useState(false)
  if (!src || broken) {
    return (
      <div className="grid h-full w-full place-items-center bg-elevated text-ink-muted" aria-hidden="true">
        <ImageIcon className="h-6 w-6" />
      </div>
    )
  }
  return <img src={src} alt="" loading="lazy" onError={() => setBroken(true)} className="h-full w-full object-cover" />
}

export function EpisodeList({
  episodes,
  watchedIds,
  progress,
  ratings,
  onRate,
  onPlay,
  onToggleWatched,
  selectionMode = false,
  selectedIds,
  onToggleSelect
}: Props): JSX.Element {
  const progressById = useMemo(() => new Map(progress.map((p) => [p.videoId, p])), [progress])
  const menu = useContextMenu()
  const [openMenuEpisodeId, setOpenMenuEpisodeId] = useState<string | null>(null)
  const now = Date.now()
  return (
    <>
    <ul className="divide-y divide-line">
      {episodes.map((ep) => {
        const released = isReleased(ep, now)
        const watched = watchedIds.has(ep.id)
        const p = progressById.get(ep.id)
        const pct = !watched && p && resumePosition(p) > 0 ? percent(p.positionSec, p.durationSec) : 0
        const episodeLabel = it.detail.episode(ep.episode)
        const watchLabel = watched ? it.common.markUnwatched : it.common.markWatched
        const score = ratings.get(ep.id) ?? null
        const sections = (): ContextMenuSection[] => [
          {
            content: <EpisodeRatingControl key={ep.id} value={score} onRate={async (value) => {
              if (await onRate(ep, value)) menu.close()
            }} />
          },
          { items: [
            { id: 'play', label: it.common.play, icon: <Play aria-hidden="true" />, disabled: !released, onSelect: () => onPlay(ep) },
            { id: 'watched', label: watchLabel, icon: watched ? <RotateCcw aria-hidden="true" /> : <Check aria-hidden="true" />, disabled: !released, onSelect: () => onToggleWatched(ep, !watched) },
            ...(score ? [{ id: 'remove-rating', label: it.ratings.remove, icon: <X aria-hidden="true" />, onSelect: () => void onRate(ep, null) }] : [])
          ] }
        ]
        const selected = Boolean(selectedIds?.has(ep.id))
        return (
          <li
            key={ep.id}
            role={selectionMode ? 'checkbox' : undefined}
            aria-checked={selectionMode ? selected : undefined}
            aria-disabled={selectionMode && !released ? true : undefined}
            tabIndex={selectionMode ? (released ? 0 : -1) : undefined}
            onClick={selectionMode && released ? () => onToggleSelect?.(ep) : undefined}
            onContextMenu={selectionMode ? undefined : (e) => {
              setOpenMenuEpisodeId(ep.id)
              menu.open(e, sections())
            }}
            onKeyDown={selectionMode ? (e) => {
              if (released && (e.key === ' ' || e.key === 'Enter')) {
                e.preventDefault()
                onToggleSelect?.(ep)
              }
            } : (e) => {
              if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) setOpenMenuEpisodeId(ep.id)
              menu.keyHandler(sections)(e)
            }}
            className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 py-3 sm:grid-cols-[8rem_minmax(0,1fr)_auto] sm:gap-x-5 lg:grid-cols-[10rem_minmax(0,1fr)_auto] ${
              selectionMode ? `rounded-lg border px-2 transition-colors ${!released ? 'cursor-not-allowed opacity-60 border-transparent' : selected ? 'cursor-pointer border-brand/60 bg-brand/5' : 'cursor-pointer border-transparent hover:bg-panel-hover'}` : ''
            }`}
          >
            <button
              type="button"
              disabled={!released}
              tabIndex={selectionMode ? -1 : undefined}
              onClick={selectionMode ? undefined : () => onPlay(ep)}
              aria-label={`${it.common.play} ${episodeLabel}: ${ep.title}`}
              className={`group relative aspect-video w-28 max-w-full overflow-hidden rounded-lg bg-elevated disabled:cursor-not-allowed disabled:opacity-60 sm:w-full ${selectionMode ? 'pointer-events-none' : ''}`}
            >
              <Still key={ep.thumbnail} src={ep.thumbnail} />
              {released && !selectionMode && (
                <span className="absolute inset-0 grid place-items-center bg-black/10 transition-colors duration-150 group-hover:bg-black/35 group-focus-visible:bg-black/35" aria-hidden="true">
                  <span className="grid h-9 w-9 place-items-center rounded-lg border border-white/30 bg-black/75 text-ink-primary transition-colors group-hover:bg-canvas">
                    <Play className="ml-0.5 h-4 w-4 fill-current" />
                  </span>
                </span>
              )}
              {pct > 0 && (
                <ProgressBar
                  value={pct}
                  label={`Avanzamento ${episodeLabel}`}
                  className="absolute inset-x-0 bottom-0 h-1 rounded-none"
                />
              )}
            </button>

            <div className="col-start-1 row-start-2 min-w-0 space-y-1 sm:col-start-2 sm:row-start-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.8125rem] tabular-nums text-ink-muted">
                <span>{episodeLabel}</span>
                {formatRuntime(ep.runtimeMin) && <span>{formatRuntime(ep.runtimeMin)}</span>}
                <span>{released ? formatDate(ep.released) : it.detail.notReleased(formatDate(ep.released))}</span>
                {score && <RatingBadge value={score} />}
                {watched && <Badge label={it.detail.watchedBadge} tone="lang" />}
              </div>
              <h3 className="break-words text-base font-semibold leading-snug">{ep.title}</h3>
              {ep.overview && <p className="line-clamp-2 max-w-[90ch] text-sm leading-relaxed text-ink-muted">{ep.overview}</p>}
            </div>

            {selectionMode ? (
              <div className="col-start-2 row-start-1 flex items-center justify-center px-2 sm:col-start-3">
                {selected ? (
                  <CheckSquare className="h-5 w-5 text-brand" aria-hidden="true" />
                ) : (
                  <Square className="h-5 w-5 text-ink-muted" aria-hidden="true" />
                )}
              </div>
            ) : (
              <div className="col-start-2 row-start-1 flex items-center gap-1 sm:col-start-3">
              <button
                type="button"
                disabled={!released}
                onClick={() => onToggleWatched(ep, !watched)}
                aria-pressed={watched}
                aria-label={watchLabel}
                title={watchLabel}
                className={`grid h-[44px] w-[44px] place-items-center rounded-lg border transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-45 ${
                  watched ? 'border-line-strong bg-elevated text-ink-primary hover:bg-panel-hover' : 'border-line text-ink-muted hover:border-line-strong hover:bg-panel hover:text-ink-primary'
                }`}
              >
                <Check className="h-5 w-5" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label={`${it.ratings.episodeActions}: ${ep.title}`}
                aria-haspopup="menu"
                aria-expanded={menu.isOpen && openMenuEpisodeId === ep.id}
                title={it.ratings.episodeActions}
                className="grid size-[44px] place-items-center rounded-lg text-ink-muted hover:bg-panel-hover hover:text-ink-primary"
                onClick={(event) => {
                  setOpenMenuEpisodeId(ep.id)
                  const rect = event.currentTarget.getBoundingClientRect()
                  menu.openAt(rect.right - 240, rect.bottom + 4, sections())
                }}
              >
                <Ellipsis className="size-5" aria-hidden="true" />
              </button>
              </div>
            )}
          </li>
        )
      })}
    </ul>
    {menu.element}
    </>
  )
}

function EpisodeRatingControl({ value, onRate }: { value: RatingScore | null; onRate: (value: RatingScore) => Promise<void> }): JSX.Element {
  const [busy, setBusy] = useState(false)
  return (
    <div>
      <p className="px-1 text-sm font-semibold text-ink-primary">{it.ratings.episode}</p>
      <ScoreRating value={value} label={it.ratings.episode} compact busy={busy} onSave={(score) => {
        setBusy(true)
        void onRate(score).finally(() => setBusy(false))
      }} />
    </div>
  )
}