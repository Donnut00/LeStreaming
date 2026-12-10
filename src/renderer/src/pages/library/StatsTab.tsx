import { Link, useNavigate } from 'react-router-dom'
import { AlertTriangle, BarChart3, CalendarDays, Clapperboard, Clock, Tv } from 'lucide-react'
import type { ReactNode } from 'react'
import { it } from '@shared/i18n/it'
import { api } from '../../lib/api'
import { formatHoursMinutes } from '../../lib/format'
import { useAsync } from '../../hooks/useAsync'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { Skeleton } from '../../components/ui/Skeleton'

function StatCard({ icon, label, value }: { icon: ReactNode; label: string; value: string }): JSX.Element {
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-line bg-panel p-5">
      <div className="flex items-center gap-2.5 text-sm font-medium text-ink-muted">
        <span className="text-ink-subtle">{icon}</span>
        <span>{label}</span>
      </div>
      <div className="font-mono text-3xl font-bold tracking-tight tabular-nums text-ink-primary">{value}</div>
    </div>
  )
}

export function StatsTab(): JSX.Element {
  const navigate = useNavigate()
  const q = useAsync(() => api().libraryGetStats(), [], ['library:changed'])

  if (q.loading && !q.data) {
    return (
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-28 w-full" />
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
  const s = q.data
  if (!s || (s.totalWatchSec === 0 && s.moviesCount === 0 && s.episodesCount === 0)) {
    return (
      <EmptyState
        icon={<BarChart3 className="h-7 w-7" />}
        title={it.library.noStats}
        action={
          <Button variant="primary" onClick={() => navigate('/')}>
            {it.library.browseTitles}
          </Button>
        }
      />
    )
  }
  const top = [...s.perSeries].sort((a, b) => b.watchSec - a.watchSec).slice(0, 5)
  return (
    <div className="flex flex-col gap-10">
      {q.error && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-semantic-warn/30 bg-panel px-4 py-3 text-base text-semantic-warn">
          <span>{it.errors.staleWarning}</span>
          <Button onClick={q.reload}>{it.common.retry}</Button>
        </div>
      )}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard icon={<Clock className="h-4 w-4" />} label={it.library.statTotal} value={formatHoursMinutes(s.totalWatchSec)} />
        <StatCard icon={<CalendarDays className="h-4 w-4" />} label={it.library.stat30} value={formatHoursMinutes(s.last30DaysSec)} />
        <StatCard icon={<Clapperboard className="h-4 w-4" />} label={it.library.statMovies} value={String(s.moviesCount)} />
        <StatCard icon={<Tv className="h-4 w-4" />} label={it.library.statEpisodes} value={String(s.episodesCount)} />
      </div>
      {top.length > 0 && (
        <section>
          <h2 className="mb-4 font-display text-xl font-semibold tracking-tight text-ink-primary">
            {it.library.topSeries}
          </h2>
          <ol className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-panel">
            {top.map((t, i) => (
              <li key={t.metaId}>
                <Link
                  to={`/detail/series/${encodeURIComponent(t.metaId)}`}
                  className="flex items-center gap-4 px-4 py-3 transition-colors duration-150 ease-out hover:bg-panel-hover"
                >
                  <span className="w-7 shrink-0 text-center font-mono text-base font-semibold tabular-nums text-ink-subtle">
                    {i + 1}
                  </span>
                  <div className="h-16 w-11 shrink-0 overflow-hidden rounded-md border border-line bg-elevated">
                    {t.poster && <img src={t.poster} alt="" className="h-full w-full object-cover" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-base font-semibold text-ink-primary">{t.name}</div>
                    <div className="mt-0.5 text-sm text-ink-muted">{it.library.episodesSeen(t.episodesWatched)}</div>
                  </div>
                  <div className="shrink-0 font-mono text-base font-semibold tabular-nums text-ink-primary">
                    {formatHoursMinutes(t.watchSec)}
                  </div>
                </Link>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  )
}
