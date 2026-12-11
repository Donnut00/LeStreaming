import { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { AlertTriangle, History } from 'lucide-react'
import { it } from '@shared/i18n/it'
import type { RatingScore } from '@shared/types'
import { api } from '../../lib/api'
import { groupHistory } from '../../lib/history'
import { useAsync } from '../../hooks/useAsync'
import { PosterCard } from '../../components/PosterCard'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { Skeleton } from '../../components/ui/Skeleton'
import { RatingBadge } from '../../components/ui/ScoreRating'

export function WatchedTab({ scoresById }: { scoresById: ReadonlyMap<string, RatingScore> }): JSX.Element {
  const navigate = useNavigate()
  const q = useAsync(() => api().libraryGetHistory(), [], ['library:changed'])
  const titles = useMemo(() => groupHistory(q.data ?? []), [q.data])

  if (q.loading && !q.data) {
    return <div className="grid grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] gap-5">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="aspect-[2/3]" />)}</div>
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
  if (titles.length === 0) {
    return (
      <EmptyState
        icon={<History className="h-7 w-7" />}
        title={it.library.watchedEmptyTitle}
        body={it.library.watchedEmptyBody}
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
      <div className="grid grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] gap-x-5 gap-y-7">
        {titles.map((t) => {
          const score = scoresById.get(t.metaId)
          return (
            <div key={t.metaId} className="min-w-0 [content-visibility:auto] [contain-intrinsic-size:auto_18rem]">
              <PosterCard
                className="w-full"
                meta={{ id: t.metaId, type: t.type, name: t.title, poster: t.poster }}
                watched
                sublabel={t.type === 'series' ? it.library.episodesSeen(t.episodesWatched) : it.library.movieSeen}
              />
              {score && <div className="mt-1.5 px-0.5"><RatingBadge value={score} /></div>}
            </div>
          )
        })}
      </div>
    </div>
  )
}
