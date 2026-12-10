import { useEffect, useMemo, useState } from 'react'
import { CheckCircle2, Film, Loader2, Play, X } from 'lucide-react'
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
  const seasons = useMemo(() => {
    const set = new Set<number>()
    for (const ep of episodes) set.add(ep.season)
    return Array.from(set).sort((a, b) => a - b)
  }, [episodes])

  const [selectedSeason, setSelectedSeason] = useState<number>(
    currentEpisode?.season ?? seasons[0] ?? 1
  )

  useEffect(() => {
    if (currentEpisode) {
      setSelectedSeason(currentEpisode.season)
    } else if (seasons.length > 0 && !seasons.includes(selectedSeason)) {
      setSelectedSeason(seasons[0])
    }
  }, [currentEpisode, seasons, selectedSeason])

  const watchedIds = useMemo(() => new Set(watchedList.map((w) => w.videoId)), [watchedList])
  const progressByVideoId = useMemo(() => {
    const map = new Map<string, Progress>()
    for (const p of progressList) map.set(p.videoId, p)
    return map
  }, [progressList])

  const seasonEpisodes = useMemo(
    () =>
      episodes
        .filter((ep) => ep.season === selectedSeason)
        .sort((a, b) => a.episode - b.episode),
    [episodes, selectedSeason]
  )

  return (
    <aside
      onClick={(e) => e.stopPropagation()}
      className="absolute inset-y-0 right-0 z-30 flex w-[460px] max-w-[92vw] flex-col border-l border-white/15 bg-[#111118]/95 text-white shadow-2xl backdrop-blur-xl"
    >
      <div className="flex items-center justify-between border-b border-white/10 px-6 py-5">
        <h2 className="text-2xl font-bold">{playerStrings.episodes}</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label={playerStrings.close}
          className="flex h-12 w-12 items-center justify-center rounded-full text-white/75 hover:bg-white/15 hover:text-white"
        >
          <X className="h-6 w-6" />
        </button>
      </div>

      {seasons.length > 1 && (
        <div className="flex gap-2 overflow-x-auto border-b border-white/10 px-6 py-3">
          {seasons.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setSelectedSeason(s)}
              className={`shrink-0 rounded-xl px-5 py-3 text-base font-bold transition ${
                s === selectedSeason
                  ? 'bg-accent text-white'
                  : 'bg-white/10 text-white/80 hover:bg-white/20'
              }`}
            >
              {playerStrings.seasonLabel(s)}
            </button>
          ))}
        </div>
      )}

      {resolveError && (
        <div className="mx-6 mt-4 rounded-xl border border-red-500/40 bg-red-500/15 px-4 py-3 text-base text-red-100">
          {resolveError}
        </div>
      )}

      <div className="flex-1 space-y-3 overflow-y-auto p-6">
        {loading ? (
          <div className="flex items-center justify-center gap-3 py-12 text-white/70">
            <Loader2 className="h-6 w-6 animate-spin" />
            <span>{playerStrings.loadingEpisodes}</span>
          </div>
        ) : seasonEpisodes.length === 0 ? (
          <p className="py-12 text-center text-white/60">{playerStrings.noEpisodes}</p>
        ) : (
          seasonEpisodes.map((ep) => {
            const isCurrent =
              currentEpisode?.id === ep.id ||
              (currentEpisode?.season === ep.season && currentEpisode?.episode === ep.episode)
            const isWatched = watchedIds.has(ep.id)
            const prog = progressByVideoId.get(ep.id)
            const pct =
              prog && prog.durationSec > 0
                ? Math.min(100, Math.round((prog.positionSec / prog.durationSec) * 100))
                : 0
            const isResolving = resolvingEpisodeId === ep.id

            return (
              <button
                key={ep.id}
                type="button"
                disabled={resolvingEpisodeId !== null}
                onClick={() => onSelectEpisode(ep)}
                className={`group flex w-full gap-4 rounded-2xl p-3 text-left transition ${
                  isCurrent
                    ? 'bg-accent/20 ring-2 ring-accent'
                    : 'bg-white/5 hover:bg-white/15'
                } disabled:opacity-70`}
              >
                <div className="relative h-20 w-32 shrink-0 overflow-hidden rounded-xl bg-white/10">
                  {ep.thumbnail ? (
                    <img
                      src={ep.thumbnail}
                      alt={ep.title}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-white/35">
                      <Film className="h-7 w-7" />
                    </div>
                  )}
                  <div className="absolute inset-0 flex items-center justify-center bg-black/35 opacity-0 transition group-hover:opacity-100">
                    {isResolving ? (
                      <Loader2 className="h-7 w-7 animate-spin text-white" />
                    ) : (
                      <Play className="h-7 w-7 fill-white text-white" />
                    )}
                  </div>
                  {pct > 0 && (
                    <div className="absolute inset-x-0 bottom-0 h-1.5 bg-black/60">
                      <div className="h-full bg-accent" style={{ width: `${pct}%` }} />
                    </div>
                  )}
                </div>

                <div className="flex min-w-0 flex-1 flex-col justify-center">
                  <div className="flex items-center gap-2 text-base font-bold text-white/70">
                    <span>E{ep.episode}</span>
                    {ep.runtimeMin ? (
                      <span>· {playerStrings.minutesShort(ep.runtimeMin)}</span>
                    ) : null}
                    {isWatched && (
                      <span className="inline-flex items-center gap-1 text-emerald-400">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {playerStrings.watched}
                      </span>
                    )}
                  </div>
                  <div className="mt-1 line-clamp-2 text-base font-semibold text-white">
                    {ep.title}
                  </div>
                  {isCurrent && (
                    <span className="mt-1 inline-block w-fit rounded bg-accent px-2 py-0.5 text-base font-bold text-white">
                      {playerStrings.nowPlaying}
                    </span>
                  )}
                  {isResolving && (
                    <span className="mt-1 text-base font-semibold text-white/80">
                      {playerStrings.resolvingStream}
                    </span>
                  )}
                </div>
              </button>
            )
          })
        )}
      </div>
    </aside>
  )
}
