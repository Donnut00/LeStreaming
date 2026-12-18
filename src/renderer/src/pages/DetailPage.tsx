import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Check, Download, Play, Plus, RotateCcw, Star } from 'lucide-react'
import { it } from '@shared/i18n/it'
import type { Episode, MediaType, MetaDetail, RatingScore } from '@shared/types'
import { api, errorMessage } from '../lib/api'
import { formatClock, formatRuntime, percent } from '../lib/format'
import {
  episodeCode,
  episodeLongLabel,
  groupSeasons,
  isReleased,
  nextEpisodeToPlay,
  resolveEpisode,
  resumePosition,
  seasonLabel,
  watchedSummary
} from '../lib/episodes'
import { isInWatchLaterList, watchLaterIdsToRemove } from '../lib/watchLater'
import { useAsync } from '../hooks/useAsync'
import { episodeRatingInput, saveRating, titleRatingInput } from '../lib/ratings'
import { Button } from '../components/ui/Button'
import { EmptyState } from '../components/ui/EmptyState'
import { ProgressBar } from '../components/ui/ProgressBar'
import { Skeleton } from '../components/ui/Skeleton'
import { Tabs } from '../components/ui/Tabs'
import { ScoreRating } from '../components/ui/ScoreRating'
import { toast } from '../store/toastStore'
import { useLibraryStatus, useLibraryStatusStore } from '../store/libraryStatus'
import { EpisodeList } from './detail/EpisodeList'
import { PlayFlowModal, type PlayTarget } from './detail/PlayFlowModal'
import { Synopsis } from './detail/Synopsis'

interface NavState {
  autoplayVideoId?: string
  autoplayResumeSec?: number
  autoplayNext?: boolean
}

type WatchLaterCheckApi = { libraryIsInWatchLater?: (metaId: string) => Promise<boolean> }

export function DetailPage(): JSX.Element {
  const params = useParams()
  const type = (params.type === 'series' ? 'series' : 'movie') as MediaType
  const id = params.id ?? ''
  return <DetailContent key={`${type}:${id}`} type={type} id={id} />
}

function DetailContent({ type, id }: { type: MediaType; id: string }): JSX.Element {
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams, setSearchParams] = useSearchParams()

  const metaQ = useAsync(() => api().metaGet(type, id), [type, id])
  const ratingsQ = useAsync(() => api().libraryGetRatings(id), [id], ['library:changed'])
  const watchedQ = useAsync(() => api().libraryGetWatchedForMeta(id), [id], ['library:changed'])
  const progressQ = useAsync(() => api().libraryGetProgressForMeta(id), [id], ['library:changed'])
  const laterQ = useAsync(() => api().libraryGetWatchLater(), [], ['library:changed'])
  const laterCheckQ = useAsync(
    async () => {
      const fn = (api() as unknown as WatchLaterCheckApi).libraryIsInWatchLater
      if (typeof fn !== 'function') return null
      return fn(id)
    },
    [id],
    ['library:changed']
  )

  const [target, setTarget] = useState<PlayTarget | null>(null)
  const [season, setSeason] = useState<number | null>(null)
  const [selectionMode, setSelectionMode] = useState(false)
  const [selectedEpisodeIds, setSelectedEpisodeIds] = useState<Set<string>>(() => new Set())
  const meta = metaQ.data

  useEffect(() => {
    setSelectionMode(false)
    setSelectedEpisodeIds(new Set())
  }, [meta?.id])
  const [savingTitleRating, setSavingTitleRating] = useState(false)
  const titleScore = ratingsQ.data?.find((r) => r.kind === 'title')?.score ?? null
  const episodeRatings = useMemo(() => new Map(
    (ratingsQ.data ?? []).filter((r) => r.kind === 'episode').map((r) => [r.id, r.score])
  ), [ratingsQ.data])

  const watchedIds = useMemo(() => new Set((watchedQ.data ?? []).map((w) => w.videoId)), [watchedQ.data])
  const progress = useMemo(() => progressQ.data ?? [], [progressQ.data])
  const seasons = useMemo(() => groupSeasons(meta?.videos), [meta?.videos])
  const isSeries = type === 'series' && seasons.length > 0
  const routeStatus = useLibraryStatus(id)
  const metaStatus = useLibraryStatus(meta && meta.id !== id ? meta.id : undefined)
  const storeStatus = metaStatus ?? routeStatus
  const inLater =
    storeStatus !== undefined
      ? storeStatus.watchLater
      : laterCheckQ.data === true || isInWatchLaterList(laterQ.data ?? [], id, meta?.id)

  const next = useMemo(
    () => (isSeries ? nextEpisodeToPlay(meta?.videos, watchedIds, progress) : null),
    [isSeries, meta?.videos, watchedIds, progress]
  )

  // Default season = season of the episode to watch next.
  useEffect(() => {
    if (season === null && seasons.length > 0) {
      setSeason(next?.episode.season ?? seasons.find((s) => s.season > 0)?.season ?? seasons[0].season)
    }
  }, [seasons, next, season])

  const startAt = useCallback(
    (videoId: string): number => resumePosition(progress.find((p) => p.videoId === videoId)),
    [progress]
  )

  const play = useCallback(
    (m: MetaDetail, ep?: Episode, resumeOverride?: number): void => {
      const videoId = ep ? ep.id : m.id
      setTarget({
        metaId: m.id,
        type: m.type,
        videoId,
        title: ep ? `${m.name} · ${episodeCode(ep)}` : m.name,
        episode: ep,
        runtimeMin: ep?.runtimeMin ?? m.runtimeMin,
        startAtSec: resumeOverride ?? startAt(videoId)
      })
    },
    [startAt]
  )

  // Open the picker for playback requested by "Continua a guardare" / hero "Guarda".
  const autoplayDone = useRef(false)
  useEffect(() => {
    const st = (location.state ?? {}) as NavState
    if (autoplayDone.current || !meta || watchedQ.loading || progressQ.loading) return
    if (!st.autoplayVideoId && !st.autoplayNext) return
    autoplayDone.current = true
    navigate(location.pathname, { replace: true, state: null })
    if (st.autoplayVideoId) {
      if (type === 'series') {
        const ep = resolveEpisode(meta.videos, st.autoplayVideoId)
        if (ep && isReleased(ep)) {
          play(meta, ep, st.autoplayResumeSec)
        } else {
          toast.info(it.detail.episodeNotFound)
        }
      } else {
        play(meta, undefined, st.autoplayResumeSec)
      }
    } else if (type === 'series') {
      if (next) play(meta, next.episode, next.resumeSec)
      else toast.info(it.detail.noReleasedEpisodes)
    } else {
      play(meta)
    }
  }, [meta, type, location, navigate, play, next, watchedQ.loading, progressQ.loading])

  // Source picker requested after a playback error (P20).
  const pickParam = searchParams.get('pick')
  useEffect(() => {
    if (!pickParam || !meta || watchedQ.loading || progressQ.loading) return
    const nextParams = new URLSearchParams(searchParams)
    nextParams.delete('pick')
    setSearchParams(nextParams, { replace: true })
    if (type === 'series') {
      const ep = resolveEpisode(meta.videos, pickParam) ?? next?.episode
      if (ep) play(meta, ep, startAt(ep.id))
      else toast.info(it.detail.episodeNotFound)
    } else {
      play(meta)
    }
  }, [pickParam, searchParams, setSearchParams, meta, type, next, watchedQ.loading, progressQ.loading, play, startAt])

  const toggleLater = async (): Promise<void> => {
    if (!meta) return
    const { setOptimistic } = useLibraryStatusStore.getState()
    const rollbacks = [
      setOptimistic(id, { watchLater: !inLater }),
      ...(meta.id !== id ? [setOptimistic(meta.id, { watchLater: !inLater })] : [])
    ]
    try {
      if (inLater) {
        const ids = watchLaterIdsToRemove(laterQ.data ?? [], id, meta.id)
        for (const targetId of ids) await api().libraryRemoveWatchLater(targetId)
      } else {
        await api().libraryAddWatchLater({
          id: meta.id,
          type: meta.type,
          name: meta.name,
          poster: meta.poster,
          background: meta.background,
          year: meta.year,
          rating: meta.rating,
          genres: meta.genres
        })
      }
      laterQ.reload()
      laterCheckQ.reload()
    } catch (e) {
      rollbacks.forEach((rb) => rb())
      toast.error(errorMessage(e))
    }
  }

  const setRating = async (score: RatingScore | null, ep?: Episode): Promise<boolean> => {
    if (!meta || (!ep && savingTitleRating)) return false
    if (!ep) setSavingTitleRating(true)
    const result = await saveRating(
      (input) => api().librarySetRating(input),
      ep ? episodeRatingInput(meta.id, ep.id, score, ep) : titleRatingInput(meta, score)
    )
    if (!ep) setSavingTitleRating(false)
    if (result.ok) ratingsQ.reload()
    else toast.error(it.ratings.saveFailed)
    return result.ok
  }

  const setWatched = async (videoId: string, watched: boolean): Promise<void> => {
    if (!meta) return
    const { setOptimistic } = useLibraryStatusStore.getState()
    const rollbacks = !isSeries && videoId === meta.id
      ? [
          setOptimistic(id, { watched, inProgress: false }),
          ...(meta.id !== id ? [setOptimistic(meta.id, { watched, inProgress: false })] : [])
        ]
      : []
    try {
      if (watched) await api().libraryMarkWatched(meta.id, videoId)
      else await api().libraryMarkUnwatched(meta.id, videoId)
      watchedQ.reload()
      progressQ.reload()
    } catch (e) {
      rollbacks.forEach((rb) => rb())
      toast.error(errorMessage(e))
    }
  }

  const markSeason = async (s: number): Promise<void> => {
    if (!meta) return
    const eps = seasons.find((g) => g.season === s)?.episodes.filter((e) => isReleased(e)) ?? []
    try {
      await api().libraryMarkSeasonWatched(meta.id, s, eps.map((e) => e.id))
      watchedQ.reload()
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  if (metaQ.loading && !meta) {
    return (
      <div className="detail-page -mt-16 pb-10">
        <Skeleton className="mb-8 h-[clamp(420px,56vh,620px)] w-full rounded-none" />
        <div className="app-container">
          <Skeleton className="h-40 w-full" />
        </div>
      </div>
    )
  }
  if (!meta) {
    return (
      <EmptyState
        title={it.detail.notFoundTitle}
        body={metaQ.error ?? undefined}
        action={
          <div className="flex gap-3">
            <Button variant="primary" onClick={metaQ.reload}>{it.common.retry}</Button>
            <Button onClick={() => navigate(-1)}>{it.common.back}</Button>
          </div>
        }
      />
    )
  }

  // ---- main action ----
  const canPlay = type === 'movie' || Boolean(next)
  const movieResume = type === 'movie' ? startAt(meta.id) : 0
  let mainLabel: string = movieResume > 0 ? it.common.resume : it.detail.play
  let mainTitle = movieResume > 0 ? it.detail.resumeFrom(formatClock(movieResume)) : undefined
  if (type === 'series' && next) {
    const code = episodeCode(next.episode)
    mainLabel = next.resumeSec > 0
      ? it.detail.resumeEpisodeShort(code)
      : next.rewatch ? it.detail.rewatch(code) : it.detail.playEpisode(code)
    if (next.resumeSec > 0) {
      mainTitle = it.detail.resumeEpisode(episodeLongLabel(next.episode), formatClock(next.resumeSec))
    }
  }
  const mainAction = (): void => {
    if (type === 'movie') play(meta)
    else if (next) play(meta, next.episode, next.resumeSec)
  }

  const summary = isSeries ? watchedSummary(meta.videos, watchedIds) : null
  const movieWatched =
    !isSeries &&
    (storeStatus !== undefined ? storeStatus.watched : watchedIds.has(meta.id) || watchedIds.has(id))
  const activeSeason = seasons.find((s) => s.season === season) ?? seasons[0]
  const bg = meta.background ?? meta.poster

  return (
    <div className="detail-page -mt-16 pb-10">
      <section className="relative isolate bg-canvas">
        {bg && (
          <div className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-full max-h-[680px] overflow-hidden" aria-hidden="true">
            <img src={bg} alt="" className="h-full w-full object-cover object-[center_14%]" />
            <div className="absolute inset-0 bg-[linear-gradient(90deg,var(--bg-canvas)_3%,rgba(13,13,14,.91)_26%,rgba(13,13,14,.66)_50%,rgba(13,13,14,.12)_82%)]" />
            <div className="absolute inset-0 bg-[linear-gradient(0deg,var(--bg-canvas)_0%,rgba(13,13,14,.6)_27%,transparent_73%)]" />
          </div>
        )}
        <div className="app-container flex min-h-[clamp(420px,56vh,620px)] flex-col pb-7 pt-[4.75rem]">
          <Button variant="ghost" className="-ml-4 self-start" icon={<ArrowLeft className="h-5 w-5" aria-hidden="true" />} onClick={() => navigate(-1)}>
            {it.common.back}
          </Button>

          <div className="mt-auto flex flex-col gap-3 pt-5">
            <h1 className="max-w-[22ch] font-display text-[clamp(2rem,3.2vw,3rem)] font-bold leading-[1.15] tracking-tight">
              {meta.logo ? (
                <img src={meta.logo} alt={meta.name} className="max-h-24 max-w-full object-contain object-left md:max-w-[20rem]" />
              ) : meta.name}
            </h1>
            <div className="flex max-w-[68ch] flex-wrap items-baseline gap-x-3 gap-y-1 text-[0.875rem] text-ink-primary">
              {meta.rating ? (
                <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                  <Star className="h-4 w-4 fill-current" aria-hidden="true" /> {meta.rating.toFixed(1).replace('.', ',')}
                </span>
              ) : null}
              {meta.year ? <span className="font-mono tabular-nums">{meta.year}</span> : null}
              {meta.runtimeMin ? <span className="font-mono tabular-nums">{formatRuntime(meta.runtimeMin)}</span> : null}
              {!!meta.genres?.length && <span>{meta.genres.slice(0, 4).join(', ')}</span>}
            </div>
            {meta.description && <Synopsis text={meta.description} />}
            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
              <span data-tour="detail-play">
                <Button size="lg" variant="hero" disabled={!canPlay} title={mainTitle} icon={<Play className="h-5 w-5 shrink-0 fill-current" aria-hidden="true" />} onClick={mainAction}>
                  {mainLabel}
                </Button>
              </span>
              <span data-tour="detail-later">
                <Button
                  size="lg"
                  icon={inLater ? <Check className="h-5 w-5 shrink-0" aria-hidden="true" /> : <Plus className="h-5 w-5 shrink-0" aria-hidden="true" />}
                  aria-pressed={inLater}
                  onClick={() => void toggleLater()}
                >
                  {inLater ? it.common.inWatchLater : it.common.watchLater}
                </Button>
              </span>
              {!isSeries && (
                <Button
                  size="lg"
                  variant="secondary"
                  icon={movieWatched ? <RotateCcw className="h-5 w-5 shrink-0" aria-hidden="true" /> : <Check className="h-5 w-5 shrink-0" aria-hidden="true" />}
                  onClick={() => void setWatched(meta.id, !movieWatched)}
                >
                  {movieWatched ? it.common.markUnwatched : it.common.markWatched}
                </Button>
              )}
            </div>
            <div className="w-full max-w-[23rem] rounded-lg border border-line bg-panel px-4 py-3">
              <h2 className="text-base font-semibold">{it.ratings.yours}</h2>
              <div className="mt-1">
                <ScoreRating
                  key={meta.id}
                  value={titleScore}
                  label={it.ratings.yours}
                  busy={savingTitleRating}
                  onSave={(score) => void setRating(score)}
                  onRemove={() => void setRating(null)}
                />
              </div>
            </div>
            {!canPlay && <p className="text-sm text-ink-muted">{it.detail.noReleasedEpisodes}</p>}
            {meta.cast && meta.cast.length > 0 && (
              <p className="max-w-[65ch] text-sm text-ink-muted">
                <span className="font-semibold text-ink-primary">{it.detail.cast}:</span> {meta.cast.slice(0, 8).join(', ')}
              </p>
            )}
          </div>
        </div>
      </section>

      {isSeries && summary && activeSeason && (
        <section data-tour="detail-episodes" aria-labelledby="detail-episodes-title" className="app-container pt-5">
          <div className="mb-4">
            <h2 id="detail-episodes-title" className="text-[1.375rem] font-semibold">{it.detail.episodes}</h2>
            <p className="mt-1 text-sm tabular-nums text-ink-muted">
              {it.detail.seasonSummary(summary.watched, summary.total, summary.remaining)}
            </p>
            <ProgressBar
              value={percent(summary.watched, summary.total)}
              label={it.detail.seasonSummary(summary.watched, summary.total, summary.remaining)}
              className="mt-2 h-1 max-w-xs"
            />
          </div>

          <div className="mb-2 flex flex-wrap items-end justify-between gap-3 border-b border-line">
            <Tabs
              idPrefix="seasons"
              label={it.detail.seasons}
              tabs={seasons.map((s) => ({ id: String(s.season), label: seasonLabel(s.season) }))}
              value={String(activeSeason.season)}
              onChange={(v) => setSeason(Number(v))}
            />
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <Button
                icon={<Download className="h-5 w-5" aria-hidden="true" />}
                onClick={() => {
                  setSelectionMode((v) => !v)
                  setSelectedEpisodeIds(new Set())
                }}
              >
                {it.downloads.bulkButton}
              </Button>
              <Button icon={<Check className="h-5 w-5" aria-hidden="true" />} onClick={() => void markSeason(activeSeason.season)}>
                {it.detail.markSeasonWatched}
              </Button>
            </div>
          </div>

          {selectionMode && (() => {
            const releasedEps = activeSeason.episodes.filter((e) => isReleased(e))
            const selectableEps = releasedEps
            const allSelected = selectableEps.length > 0 && selectableEps.every((e) => selectedEpisodeIds.has(e.id))
            return (
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-elevated px-3 py-2.5">
                <div className="flex flex-wrap items-center gap-3">
                  <Button
                    disabled={selectableEps.length === 0}
                    onClick={() => {
                      setSelectedEpisodeIds((prev) => {
                        const next = new Set(prev)
                        if (allSelected) selectableEps.forEach((e) => next.delete(e.id))
                        else selectableEps.forEach((e) => next.add(e.id))
                        return next
                      })
                    }}
                  >
                    {allSelected ? it.downloads.bulkDeselectAll : it.downloads.bulkSelectAll}
                  </Button>
                  <span className="text-sm tabular-nums text-ink-muted">
                    {it.downloads.bulkSelectedCount}: {selectedEpisodeIds.size}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="primary"
                    icon={<Download className="h-4 w-4" aria-hidden="true" />}
                    disabled={selectedEpisodeIds.size === 0}
                    onClick={() => {
                      const sorted = (meta.videos ?? [])
                        .filter((ep) => selectedEpisodeIds.has(ep.id) && isReleased(ep))
                        .sort((a, b) => (a.season ?? 0) - (b.season ?? 0) || (a.episode ?? 0) - (b.episode ?? 0))
                      if (sorted.length === 0) return
                      const first = sorted[0]
                      setTarget({
                        metaId: meta.id,
                        type: meta.type,
                        videoId: first.id,
                        title: `${meta.name} · ${episodeCode(first)}`,
                        episode: first,
                        runtimeMin: first.runtimeMin ?? meta.runtimeMin,
                        bulk: { seriesTitle: meta.name, episodes: sorted }
                      })
                    }}
                  >
                    {it.downloads.bulkStart} ({selectedEpisodeIds.size})
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setSelectionMode(false)
                      setSelectedEpisodeIds(new Set())
                    }}
                  >
                    {it.downloads.bulkCancel}
                  </Button>
                </div>
              </div>
            )
          })()}

          <div
            id={`seasons-panel-${activeSeason.season}`}
            role="tabpanel"
            aria-labelledby={`seasons-tab-${activeSeason.season}`}
          >
            <EpisodeList
              episodes={activeSeason.episodes}
              watchedIds={watchedIds}
              progress={progress}
              ratings={episodeRatings}
              onRate={(ep, score) => setRating(score, ep)}
              onPlay={(ep) => play(meta, ep)}
              onToggleWatched={(ep, w) => void setWatched(ep.id, w)}
              selectionMode={selectionMode}
              selectedIds={selectedEpisodeIds}
              onToggleSelect={(ep) => {
                setSelectedEpisodeIds((prev) => {
                  const next = new Set(prev)
                  if (next.has(ep.id)) next.delete(ep.id)
                  else next.add(ep.id)
                  return next
                })
              }}
            />
          </div>
        </section>
      )}
      {type === 'series' && !isSeries && <div className="app-container"><EmptyState title={it.detail.noEpisodes} /></div>}

      {target && <PlayFlowModal target={target} onClose={() => setTarget(null)} onBulkStarted={() => { setSelectionMode(false); setSelectedEpisodeIds(new Set()) }} />}
    </div>
  )
}