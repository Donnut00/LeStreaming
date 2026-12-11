import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { AlertTriangle, Film, Play, PlayCircle } from 'lucide-react'
import { it } from '@shared/i18n/it'
import type { ContinueWatchingItem, RatingScore } from '@shared/types'
import { api } from '../../lib/api'
import { episodeLongLabel, videoIdToLongLabel } from '../../lib/episodes'
import { percent } from '../../lib/format'
import { useAsync } from '../../hooks/useAsync'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { ProgressBar } from '../../components/ui/ProgressBar'
import { Skeleton } from '../../components/ui/Skeleton'
import { RatingBadge } from '../../components/ui/ScoreRating'

function ContinueCard({ item, score }: { item: ContinueWatchingItem; score?: RatingScore }): JSX.Element {
  const [broken, setBroken] = useState(false)
  const imgSrc = item.meta.background || item.meta.poster
  const showImage = !!imgSrc && !broken
  const code = item.nextEpisode
    ? `${it.home.nextEpisode} ${episodeLongLabel(item.nextEpisode)}`
    : videoIdToLongLabel(item.videoId)
  const pct = item.progress ? percent(item.progress.positionSec, item.progress.durationSec) : undefined
  const resumeSec = item.nextEpisode ? 0 : item.progress ? Math.floor(item.progress.positionSec) : undefined
  const autoplayVideoId = item.nextEpisode?.id ?? item.videoId

  return (
    <Link
      to={`/detail/${item.meta.type}/${encodeURIComponent(item.meta.id)}`}
      state={autoplayVideoId ? { autoplayVideoId, autoplayResumeSec: resumeSec } : undefined}
      draggable={false}
      className="group block rounded-lg"
      title={item.meta.name}
    >
      <div className="relative aspect-video overflow-hidden rounded-lg border border-line bg-panel transition duration-150 ease-out group-hover:scale-[1.02] group-hover:border-line-strong">
        {showImage ? (
          <img
            src={imgSrc}
            alt=""
            loading="lazy"
            width={320}
            height={180}
            draggable={false}
            onError={() => setBroken(true)}
            className="h-full w-full object-cover object-center"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-elevated text-ink-muted">
            <Film className="h-10 w-10" aria-hidden="true" />
          </div>
        )}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/90 via-black/35 to-transparent" />
        <div className="absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-black/60 text-ink-primary opacity-0 transition duration-150 ease-out group-hover:opacity-100">
          <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
        </div>
        <div className="absolute inset-x-0 bottom-0 flex flex-col gap-2 p-3.5">
          <div className="min-w-0">
            <div className="truncate text-base font-semibold leading-snug text-ink-primary">
              {item.meta.name}
            </div>
            {score && <div className="mt-1"><RatingBadge value={score} /></div>}
            {code && (
              <div className="mt-0.5 truncate font-mono text-xs font-medium tabular-nums text-ink-muted">
                {code}
              </div>
            )}
          </div>
          {pct !== undefined && pct > 0 && (
            <ProgressBar value={pct} label={`Avanzamento: ${item.meta.name}`} />
          )}
        </div>
      </div>
    </Link>
  )
}

export function ContinueWatchingTab({ scoresById }: { scoresById: ReadonlyMap<string, RatingScore> }): JSX.Element {
  const navigate = useNavigate()
  const q = useAsync(() => api().libraryGetContinueWatching(), [], ['library:changed', 'addons:changed'])

  if (q.loading && !q.data) {
    return (
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="aspect-video w-full" />
        ))}
      </div>
    )
  }
  if (q.error && !q.data) {
    return (
      <EmptyState
        icon={<AlertTriangle className="h-7 w-7 text-semantic-warn" />}
        title={it.errors.loadFailed}
        body={q.error}
        action={<Button variant="primary" onClick={q.reload}>{it.common.retry}</Button>}
      />
    )
  }
  const items = q.data ?? []
  if (items.length === 0) {
    return (
      <EmptyState
        icon={<PlayCircle className="h-7 w-7" />}
        title={it.library.watchingEmptyTitle}
        body={it.library.watchingEmptyBody}
        action={
          <Button variant="primary" onClick={() => navigate('/')}>
            {it.library.browseTitles}
          </Button>
        }
      />
    )
  }

  return (
    <div>
      {q.error && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-semantic-warn/30 bg-panel px-4 py-3 text-base text-semantic-warn">
          <span>{it.errors.staleWarning}</span>
          <Button onClick={q.reload}>{it.common.retry}</Button>
        </div>
      )}
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {items.map((item) => (
          <ContinueCard key={`${item.meta.id}-${item.videoId}`} item={item} score={scoresById.get(item.meta.id)} />
        ))}
      </div>
    </div>
  )
}
