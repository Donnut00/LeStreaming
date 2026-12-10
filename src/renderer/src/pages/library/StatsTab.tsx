import { Link } from 'react-router-dom'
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
    <div className="flex flex-col gap-3 rounded-2xl bg-gradient-to-br from-surface-2 to-surface p-6 ring-1 ring-white/10">
      <div className="flex items-center gap-3 text-lg text-text-muted">{icon}{label}</div>
      <div className="text-4xl font-extrabold tracking-tight">{value}</div>
    </div>
  )
}

export function StatsTab(): JSX.Element {
  const q = useAsync(() => api().libraryGetStats(), [], ['library:changed'])
  if (q.loading && !q.data) return <Skeleton className="h-64 w-full" />
  if (q.error && !q.data) {
    return (
      <EmptyState
        icon={<AlertTriangle className="h-14 w-14 text-amber-400" />}
        title={it.errors.loadFailed}
        body={q.error}
        action={<Button variant="primary" onClick={q.reload}>{it.common.retry}</Button>}
      />
    )
  }
  const s = q.data
  if (!s || (s.totalWatchSec === 0 && s.moviesCount === 0 && s.episodesCount === 0)) {
    return <EmptyState icon={<BarChart3 className="h-14 w-14" />} title={it.library.noStats} />
  }
  const top = [...s.perSeries].sort((a, b) => b.watchSec - a.watchSec).slice(0, 5)
  return (
    <div className="flex flex-col gap-10">
      {q.error && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-amber-500/15 px-4 py-3 text-base text-amber-200">
          <span>{it.errors.staleWarning}</span>
          <Button onClick={q.reload}>{it.common.retry}</Button>
        </div>
      )}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(13rem,1fr))] gap-5">
        <StatCard icon={<Clock className="h-6 w-6" />} label={it.library.statTotal} value={formatHoursMinutes(s.totalWatchSec)} />
        <StatCard icon={<CalendarDays className="h-6 w-6" />} label={it.library.stat30} value={formatHoursMinutes(s.last30DaysSec)} />
        <StatCard icon={<Clapperboard className="h-6 w-6" />} label={it.library.statMovies} value={String(s.moviesCount)} />
        <StatCard icon={<Tv className="h-6 w-6" />} label={it.library.statEpisodes} value={String(s.episodesCount)} />
      </div>
      {top.length > 0 && (
        <section>
          <h2 className="mb-4 text-2xl font-bold">{it.library.topSeries}</h2>
          <ol className="flex flex-col gap-3">
            {top.map((t, i) => (
              <li key={t.metaId}>
                <Link to={`/detail/series/${encodeURIComponent(t.metaId)}`} className="flex items-center gap-5 rounded-2xl bg-surface p-3 pr-6 hover:bg-surface-hover">
                  <span className="w-8 text-center text-2xl font-extrabold text-text-muted">{i + 1}</span>
                  <div className="h-24 w-16 shrink-0 overflow-hidden rounded-lg bg-surface-2">
                    {t.poster && <img src={t.poster} alt="" className="h-full w-full object-cover" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xl font-bold">{t.name}</div>
                    <div className="text-base text-text-muted">{it.library.episodesSeen(t.episodesWatched)}</div>
                  </div>
                  <div className="text-xl font-bold">{formatHoursMinutes(t.watchSec)}</div>
                </Link>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  )
}
