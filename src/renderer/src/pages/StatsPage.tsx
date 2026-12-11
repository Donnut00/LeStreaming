import { it } from '@shared/i18n/it'
import { api } from '../lib/api'
import { ratedTitles } from '../lib/ratings'
import { useAsync } from '../hooks/useAsync'
import { StatsTab } from './library/StatsTab'
import { TitleRatings } from './library/TitleRatings'

export function StatsPage(): JSX.Element {
  const q = useAsync(() => api().libraryGetTitleRatings(), [], ['library:changed'])
  const ratings = ratedTitles(q.data ?? [])
  return (
    <div className="w-full space-y-10">
      <h1 className="font-display text-3xl font-bold tracking-tight text-ink-primary">{it.account.statsTitle}</h1>
      <StatsTab />
      <TitleRatings ratings={ratings} loading={q.loading && !q.data} failed={Boolean(q.error)} onRetry={q.reload} />
    </div>
  )
}
