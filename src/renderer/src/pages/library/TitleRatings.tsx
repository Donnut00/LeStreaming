import { Link } from 'react-router-dom'
import { Film } from 'lucide-react'
import { it } from '@shared/i18n/it'
import type { Rating } from '@shared/types'
import { Button } from '../../components/ui/Button'
import { RatingBadge } from '../../components/ui/ScoreRating'
import { Skeleton } from '../../components/ui/Skeleton'

const dateFormat = new Intl.DateTimeFormat('it-IT', { dateStyle: 'medium' })

export function TitleRatings({ ratings, loading, failed, onRetry }: {
  ratings: Rating[]
  loading: boolean
  failed: boolean
  onRetry: () => void
}): JSX.Element {
  return (
    <section aria-labelledby="title-ratings" aria-busy={loading}>
      <h2 id="title-ratings" className="mb-4 scroll-mt-20 text-balance font-display text-xl font-semibold">{it.ratings.yourRatings}</h2>
      {loading && <Skeleton className="h-16 w-full" />}
      {failed && (
        <div className="flex flex-wrap items-center gap-3">
          <p role="status" className="text-ink-muted">{ratings.length ? it.errors.staleWarning : it.errors.loadFailed}</p>
          <Button onClick={onRetry}>{it.common.retry}</Button>
        </div>
      )}
      {!loading && !failed && ratings.length === 0 && <p className="text-ink-muted">{it.ratings.empty}</p>}
      {ratings.length > 0 && (
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {ratings.map(({ metaId, meta, score, ratedAt }) => {
            const row = (
              <>
                <div className="grid h-16 w-11 shrink-0 place-items-center overflow-hidden rounded-md border border-line bg-elevated text-ink-subtle">
                  {meta?.poster ? (
                    <img src={meta.poster} alt="" width={44} height={64} loading="lazy" className="h-full w-full object-cover" />
                  ) : (
                    <Film className="h-5 w-5" aria-hidden="true" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold" title={meta?.name ?? metaId}>{meta?.name ?? metaId}</div>
                  <time className="text-sm tabular-nums text-ink-muted" dateTime={new Date(ratedAt).toISOString()}>
                    {dateFormat.format(ratedAt)}
                  </time>
                </div>
                <RatingBadge value={score} />
              </>
            )
            const rowClass = 'flex min-h-[64px] items-center gap-3 rounded-lg border border-line bg-panel p-3'
            return (
              <li key={metaId} className="min-w-0 [content-visibility:auto] [contain-intrinsic-size:auto_4rem]">
                {meta ? (
                  <Link to={`/detail/${meta.type}/${encodeURIComponent(metaId)}`} className={`${rowClass} hover:bg-panel-hover focus-visible:outline-offset-[-2px]`}>
                    {row}
                  </Link>
                ) : <div className={rowClass}>{row}</div>}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
