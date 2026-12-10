import { useMemo, useState } from 'react'
import { CheckCircle2, ChevronDown, Film, Loader2, X } from 'lucide-react'
import type { Episode, Progress, Watched } from '@shared/types'
import { playerStrings } from '../strings'

interface EpisodesDrawerProps {
  episodes: Episode[]
  currentEpisode?: Episode
  watchedList: Watched[]
  progressList: Progress[]
  loading: boolean
  resolvingEpisodeId: string | null
  resolveError: string | null
  onSelectEpisode: (episode: Episode) => void
  onClose: () => void
}

export function EpisodesDrawer({
  episodes,
  currentEpisode,
  watchedList,
  progressList,
  loading,
  resolvingEpisodeId,
  resolveError,
  onSelectEpisode,
  onClose
}: EpisodesDrawerProps): JSX.Element {
  const seasons = useMemo(
    () => [...new Set(episodes.map((ep) => ep.season))].sort((a, b) => a - b),
    [episodes]
  )
  // Browse a different season without resetting it on every render of the current episode.
  const [browsing, setBrowsing] = useState<{ currentId?: string; season: number } | null>(null)
  const preferred = browsing && browsing.currentId === currentEpisode?.id
    ? browsing.season
    : currentEpisode?.season
  const selectedSeason = preferred !== undefined && seasons.includes(preferred)
    ? preferred
    : seasons[0]

  const watchedIds = useMemo(() => new Set(watchedList.map((w) => w.videoId)), [watchedList])
  const progressByVideoId = useMemo(
    () => new Map(progressList.map((p) => [p.videoId, p])),
    [progressList]
  )
  const seasonEpisodes = useMemo(
    () => episodes.filter((ep) => ep.season === selectedSeason).sort((a, b) => a.episode - b.episode),
    [episodes, selectedSeason]
  )

  return (
    <aside id="player-episodes" aria-labelledby="player-episodes-title" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()} className="player-drawer w-[400px]">
      <header className="player-drawer-header">
        <h2 id="player-episodes-title">{playerStrings.episodes}</h2>
        <button type="button" className="player-button" onClick={onClose} aria-label={playerStrings.close} title={playerStrings.close}><X /></button>
      </header>
      {seasons.length > 1 && (
        <div className="relative mb-[8px] shrink-0">
          <select className="min-h-[44px] w-full appearance-none rounded-md border border-[var(--border-strong)] bg-surface-2 px-[12px] pr-[44px]" value={selectedSeason} aria-label={playerStrings.season} onChange={(e) => setBrowsing({ currentId: currentEpisode?.id, season: Number(e.target.value) })}>
            {seasons.map((season) => <option key={season} value={season}>{playerStrings.seasonLabel(season)}</option>)}
          </select>
          <ChevronDown className="pointer-events-none absolute right-[12px] top-1/2 size-[22px] -translate-y-1/2" aria-hidden="true" />
        </div>
      )}
      {resolveError && <p role="alert" className="my-[8px] text-[var(--state-danger)]">{resolveError}</p>}
      <div className="player-drawer-scroll">
        {loading ? (
          <div role="status" className="player-meta flex items-center gap-[8px] py-[16px]">
            <Loader2 className="size-[22px] motion-safe:animate-spin" aria-hidden="true" />
            {playerStrings.loadingEpisodes}
          </div>
        ) : seasonEpisodes.length === 0 ? (
          <p className="player-meta py-[16px]">{playerStrings.noEpisodes}</p>
        ) : (
          seasonEpisodes.map((ep) => {
            const isCurrent = currentEpisode?.id === ep.id ||
              (currentEpisode?.season === ep.season && currentEpisode?.episode === ep.episode)
            const isWatched = watchedIds.has(ep.id)
            const prog = progressByVideoId.get(ep.id)
            const pct = prog && prog.durationSec > 0
              ? Math.min(100, Math.round((prog.positionSec / prog.durationSec) * 100))
              : 0
            const isResolving = resolvingEpisodeId === ep.id

            return (
              <button key={ep.id} type="button" disabled={resolvingEpisodeId !== null} aria-current={isCurrent || undefined} onClick={() => onSelectEpisode(ep)} className="player-track !min-h-[72px] !justify-start !gap-[12px] disabled:opacity-70">
                <span className="relative grid h-[54px] w-[96px] shrink-0 place-items-center overflow-hidden rounded-md bg-surface-2 text-[var(--text-muted)]">
                  {ep.thumbnail ? <img src={ep.thumbnail} alt="" className="size-full object-cover" /> : <Film className="size-[24px]" aria-hidden="true" />}
                  {pct > 0 && (
                    <span className="absolute inset-x-0 bottom-0 h-[3px] bg-black/60" role="progressbar" aria-label={playerStrings.progress} aria-valuenow={pct}>
                      <span className="block h-full bg-accent" style={{ width: `${pct}%` }} />
                    </span>
                  )}
                </span>
                <span className="min-w-0 flex-1 leading-snug">
                  <span className="line-clamp-2 font-semibold" title={ep.title}>{ep.episode}. {ep.title}</span>
                  <span className="player-meta flex flex-wrap items-center gap-x-[8px] tabular-nums">
                    {ep.runtimeMin ? <span>{playerStrings.minutesShort(ep.runtimeMin)}</span> : null}
                    {isWatched && <span className="inline-flex items-center gap-[4px]"><CheckCircle2 className="size-[16px] text-accent" aria-hidden="true" />{playerStrings.watched}</span>}
                  </span>
                  {isCurrent && <span className="player-meta block !text-[var(--accent-hover)]">{playerStrings.nowPlaying}</span>}
                  {isResolving && <span role="status" className="player-meta flex items-center gap-[4px]"><Loader2 className="size-[16px] motion-safe:animate-spin" aria-hidden="true" />{playerStrings.resolvingStream}</span>}
                </span>
              </button>
            )
          })
        )}
      </div>
    </aside>
  )
}
