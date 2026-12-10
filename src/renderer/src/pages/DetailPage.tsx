import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Check, ListVideo, Play, Plus, RotateCcw, Star, Tv } from 'lucide-react'
import { it } from '@shared/i18n/it'
import type { Episode, MediaType, MetaDetail } from '@shared/types'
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
import { Button } from '../components/ui/Button'
import { EmptyState } from '../components/ui/EmptyState'
import { ProgressBar } from '../components/ui/ProgressBar'
import { Skeleton } from '../components/ui/Skeleton'
import { Tabs } from '../components/ui/Tabs'
import { toast } from '../store/toastStore'
import { EpisodeList } from './detail/EpisodeList'
import { PlayFlowModal, type PlayTarget } from './detail/PlayFlowModal'

interface NavState {
  autoplayVideoId?: string
  autoplayResumeSec?: number
  autoplayNext?: boolean
}

type WatchLaterCheckApi = { libraryIsInWatchLater?: (metaId: string) => Promise<boolean> }

export function DetailPage(): JSX.Element {
  const params = useParams()
  const type = (params.type === 'series' ? 'series' : 'movie') as MediaType
  const id = decodeURIComponent(params.id ?? '')
  return <DetailContent key={`${type}:${id}`} type={type} id={id} />
}

function DetailContent({ type, id }: { type: MediaType; id: string }): JSX.Element {
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams, setSearchParams] = useSearchParams()

  const metaQ = useAsync(() => api().metaGet(type, id), [type, id])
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
  const meta = metaQ.data

  const watchedIds = useMemo(() => new Set((watchedQ.data ?? []).map((w) => w.videoId)), [watchedQ.data])
  const progress = useMemo(() => progressQ.data ?? [], [progressQ.data])
  const seasons = useMemo(() => groupSeasons(meta?.videos), [meta?.videos])
  const isSeries = type === 'series' && seasons.length > 0
  const inLater =
    laterCheckQ.data === true || isInWatchLaterList(laterQ.data ?? [], id, meta?.id)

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
    (m: MetaDetail, ep: Episode | undefined, mode: 'auto' | 'choose', resumeOverride?: number): void => {
      const videoId = ep ? ep.id : m.id
      setTarget({
        metaId: m.id,
        type: m.type,
        videoId,
        title: ep ? `${m.name} · ${episodeCode(ep)}` : m.name,
        episode: ep,
        startAtSec: resumeOverride ?? startAt(videoId),
        mode
      })
    },
    [startAt]
  )

  // Autoplay requested by "Continua a guardare" / hero "Guarda".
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
          play(meta, ep, 'auto', st.autoplayResumeSec)
        } else {
          toast.info(it.detail.episodeNotFound)
        }
      } else {
        play(meta, undefined, 'auto', st.autoplayResumeSec)
      }
    } else if (type === 'series') {
      if (next) play(meta, next.episode, 'auto', next.resumeSec)
      else toast.info(it.detail.noReleasedEpisodes)
    } else {
      play(meta, undefined, 'auto')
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
      if (ep) play(meta, ep, 'choose', startAt(ep.id))
      else toast.info(it.detail.episodeNotFound)
    } else {
      play(meta, undefined, 'choose')
    }
  }, [pickParam, searchParams, setSearchParams, meta, type, next, watchedQ.loading, progressQ.loading, play, startAt])

  const toggleLater = async (): Promise<void> => {
    if (!meta) return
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
      toast.error(errorMessage(e))
    }
  }

  const setWatched = async (videoId: string, watched: boolean): Promise<void> => {
    if (!meta) return
    try {
      if (watched) await api().libraryMarkWatched(meta.id, videoId)
      else await api().libraryMarkUnwatched(meta.id, videoId)
      watchedQ.reload()
      progressQ.reload()
    } catch (e) {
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
      <div className="mx-auto max-w-[100rem]">
        <Skeleton className="mb-8 h-[30rem] w-full rounded-3xl" />
        <Skeleton className="h-40 w-full" />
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
  let mainLabel: string = it.detail.play
  let mainAction = (): void => {
    if (type === 'movie') play(meta, undefined, 'auto')
  }
  let movieResume = 0
  if (type === 'series' && next) {
    const code = episodeLongLabel(next.episode)
    mainLabel =
      next.resumeSec > 0
        ? it.detail.resumeEpisode(code, formatClock(next.resumeSec))
        : next.rewatch
          ? it.detail.rewatch(code)
          : it.detail.playEpisode(code)
    mainAction = (): void => play(meta, next.episode, 'auto', next.resumeSec)
  } else if (type === 'series') {
    mainLabel = it.detail.noReleasedEpisodes
  } else {
    movieResume = startAt(meta.id)
    if (movieResume > 0) mainLabel = it.detail.resumeFrom(formatClock(movieResume))
  }
  const chooseAction = (): void => {
    if (type === 'series') {
      if (next) play(meta, next.episode, 'choose', next.resumeSec)
      return
    }
    play(meta, undefined, 'choose')
  }

  const summary = isSeries ? watchedSummary(meta.videos, watchedIds) : null
  const movieWatched = !isSeries && watchedIds.has(meta.id)
  const activeSeason = seasons.find((s) => s.season === season) ?? seasons[0]
  const bg = meta.background ?? meta.poster

  return (
    <div className="mx-auto max-w-[100rem]">
      <Button variant="ghost" className="mb-4" icon={<ArrowLeft className="h-6 w-6" />} onClick={() => navigate(-1)}>
        {it.common.back}
      </Button>

      <div className="relative isolate mb-10 overflow-hidden rounded-3xl bg-surface-2 shadow-2xl ring-1 ring-white/10">
        {bg && <img src={bg} alt="" className="absolute inset-0 -z-20 h-full w-full object-cover object-top" />}
        <div className="absolute inset-0 -z-10 bg-gradient-to-r from-bg via-bg/90 to-bg/20" />
        <div className="absolute inset-0 -z-10 bg-gradient-to-t from-bg via-transparent to-transparent" />
        <div className="flex min-h-[30rem] max-w-3xl flex-col justify-end gap-5 p-10">
          {meta.logo ? (
            <img src={meta.logo} alt={meta.name} className="max-h-28 max-w-md self-start object-contain object-left drop-shadow-xl" />
          ) : (
            <h1 className="text-5xl font-extrabold leading-tight tracking-tight drop-shadow-lg">{meta.name}</h1>
          )}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-lg">
            {meta.rating ? (
              <span className="flex items-center gap-1.5 font-semibold text-amber-300">
                <Star className="h-5 w-5 fill-current" /> {meta.rating.toFixed(1).replace('.', ',')}
              </span>
            ) : null}
            {meta.year ? <span>{meta.year}</span> : null}
            {meta.runtimeMin ? <span>{formatRuntime(meta.runtimeMin)}</span> : null}
            {meta.genres?.slice(0, 4).map((g) => (
              <span key={g} className="rounded-full bg-white/10 px-3 py-0.5 text-base">{g}</span>
            ))}
          </div>
          {meta.description && <p className="max-w-2xl text-lg leading-relaxed text-text-primary/90">{meta.description}</p>}
          {meta.cast && meta.cast.length > 0 && (
            <p className="max-w-3xl text-base text-text-muted">
              <span className="font-semibold text-text-primary">{it.detail.cast}:</span> {meta.cast.slice(0, 8).join(', ')}
            </p>
          )}
          <div className="mt-2 flex flex-wrap gap-3">
            <span data-tour="detail-play">
              <Button size="lg" variant="primary" disabled={!canPlay} icon={<Play className="h-6 w-6 fill-current" />} onClick={mainAction}>
                {mainLabel}
              </Button>
            </span>
            <Button size="lg" disabled={!canPlay} icon={<ListVideo className="h-6 w-6" />} onClick={chooseAction}>{it.common.chooseSource}</Button>
            <span data-tour="detail-later">
              <Button
                size="lg"
                icon={inLater ? <Check className="h-6 w-6" /> : <Plus className="h-6 w-6" />}
                aria-pressed={inLater}
                onClick={() => void toggleLater()}
              >
                {inLater ? it.common.inWatchLater : it.common.watchLater}
              </Button>
            </span>
            {!isSeries && (
              <Button
                size="lg"
                variant="ghost"
                icon={movieWatched ? <RotateCcw className="h-6 w-6" /> : <Check className="h-6 w-6" />}
                onClick={() => void setWatched(meta.id, !movieWatched)}
              >
                {movieWatched ? it.common.markUnwatched : it.common.markWatched}
              </Button>
            )}
          </div>
        </div>
      </div>

      {isSeries && summary && activeSeason && (
        <section data-tour="detail-episodes" className="flex flex-col gap-6">
          <div className="flex flex-wrap items-center gap-6 rounded-2xl bg-surface p-6">
            <Tv className="h-10 w-10 shrink-0 text-accent" />
            <div className="min-w-[16rem] flex-1">
              <div className="mb-3 text-xl font-semibold">
                {it.detail.seasonSummary(summary.watched, summary.total, summary.remaining)}
              </div>
              <ProgressBar
                value={percent(summary.watched, summary.total)}
                label={it.detail.seasonSummary(summary.watched, summary.total, summary.remaining)}
                className="h-3"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4">
            <Tabs
              idPrefix="seasons"
              label={it.detail.seasons}
              tabs={seasons.map((s) => ({ id: String(s.season), label: seasonLabel(s.season) }))}
              value={String(activeSeason.season)}
              onChange={(v) => setSeason(Number(v))}
            />
            <Button icon={<Check className="h-5 w-5" />} onClick={() => void markSeason(activeSeason.season)}>
              {it.detail.markSeasonWatched}
            </Button>
          </div>

          <div
            id={`seasons-panel-${activeSeason.season}`}
            role="tabpanel"
            aria-labelledby={`seasons-tab-${activeSeason.season}`}
          >
            <EpisodeList
              episodes={activeSeason.episodes}
              watchedIds={watchedIds}
              progress={progress}
              onPlay={(ep) => play(meta, ep, 'auto')}
              onToggleWatched={(ep, w) => void setWatched(ep.id, w)}
            />
          </div>
        </section>
      )}
      {type === 'series' && !isSeries && <EmptyState title={it.detail.noEpisodes} />}

      {target && <PlayFlowModal target={target} onClose={() => setTarget(null)} />}
    </div>
  )
}
