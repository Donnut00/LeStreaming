import { useMemo } from 'react'
import { Navigate, useSearchParams } from 'react-router-dom'
import { api } from '../lib/api'
import { ratedTitles } from '../lib/ratings'
import { useAsync } from '../hooks/useAsync'
import { it } from '@shared/i18n/it'
import { Tabs } from '../components/ui/Tabs'
import { ContinueWatchingTab } from './library/ContinueWatchingTab'
import { DownloadsTab } from './library/DownloadsTab'
import { WatchedTab } from './library/WatchedTab'
import { WatchLaterTab } from './library/WatchLaterTab'

type TabId = 'watching' | 'later' | 'watched' | 'downloads'

export function LibraryPage(): JSX.Element {
  const [params, setParams] = useSearchParams()
  const requested = params.get('tab')
  const tab: TabId = requested === 'later' || requested === 'watched' || requested === 'downloads' ? requested : 'watching'
  const q = useAsync(() => api().libraryGetTitleRatings(), [], ['library:changed'])
  const ratings = useMemo(() => ratedTitles(q.data ?? []), [q.data])
  const scoresById = useMemo(() => new Map(ratings.map((r) => [r.metaId, r.score])), [ratings])
  if (requested === 'stats') return <Navigate to="/stats" replace />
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
            { id: 'downloads', label: it.library.tabDownloads }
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
        {tab === 'downloads' && <DownloadsTab />}
        {tab === 'watched' && <WatchedTab scoresById={scoresById} ratingsLoaded={q.data != null && !q.error} />}
      </div>
    </div>
  )
}
