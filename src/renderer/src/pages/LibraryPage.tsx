import { useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api } from '../lib/api'
import { ratedTitles } from '../lib/ratings'
import { useAsync } from '../hooks/useAsync'
import { it } from '@shared/i18n/it'
import { Tabs } from '../components/ui/Tabs'
import { ContinueWatchingTab } from './library/ContinueWatchingTab'
import { StatsTab } from './library/StatsTab'
import { WatchedTab } from './library/WatchedTab'
import { WatchLaterTab } from './library/WatchLaterTab'
import { TitleRatings } from './library/TitleRatings'

type TabId = 'watching' | 'later' | 'watched' | 'stats'

export function LibraryPage(): JSX.Element {
  const [params, setParams] = useSearchParams()
  const requested = params.get('tab')
  const tab: TabId = requested === 'later' || requested === 'watched' || requested === 'stats' ? requested : 'watching'
  const q = useAsync(() => api().libraryGetTitleRatings(), [], ['library:changed'])
  const ratings = useMemo(() => ratedTitles(q.data ?? []), [q.data])
  const scoresById = useMemo(() => new Map(ratings.map((r) => [r.metaId, r.score])), [ratings])
  return (
    <div className="w-full">
      <h1 className="mb-6 font-display text-3xl font-bold tracking-tight text-ink-primary">
        {it.library.title}
      </h1>
      <div className="mb-8">
        <Tabs
          tourId="library-tabs"
          idPrefix="library"
          label={it.library.title}
          value={tab}
          onChange={(next) => {
            const updated = new URLSearchParams(params)
            if (next === 'watching') updated.delete('tab')
            else updated.set('tab', next)
            setParams(updated, { replace: true })
          }}
          tabs={[
            { id: 'watching', label: it.library.tabWatching },
            { id: 'later', label: it.library.tabLater },
            { id: 'watched', label: it.library.tabWatched },
            { id: 'stats', label: it.library.tabStats }
          ]}
        />
      </div>
      <div
        id={`library-panel-${tab}`}
        role="tabpanel"
        aria-labelledby={`library-tab-${tab}`}
        data-tour="library-content"
      >
        {tab === 'watching' && <ContinueWatchingTab scoresById={scoresById} />}
        {tab === 'later' && <WatchLaterTab scoresById={scoresById} />}
        {tab === 'watched' && <WatchedTab scoresById={scoresById} />}
        {tab === 'stats' && (
          <div className="space-y-10">
            <StatsTab />
            <TitleRatings ratings={ratings} loading={q.loading && !q.data} failed={Boolean(q.error)} onRetry={q.reload} />
          </div>
        )}
      </div>
    </div>
  )
}
