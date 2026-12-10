import { useState } from 'react'
import { it } from '@shared/i18n/it'
import { Tabs } from '../components/ui/Tabs'
import { StatsTab } from './library/StatsTab'
import { WatchedTab } from './library/WatchedTab'
import { WatchLaterTab } from './library/WatchLaterTab'

type TabId = 'later' | 'watched' | 'stats'

export function LibraryPage(): JSX.Element {
  const [tab, setTab] = useState<TabId>('later')
  return (
    <div className="mx-auto max-w-6xl">
      <h1 className="mb-6 text-4xl font-extrabold">{it.library.title}</h1>
      <div className="mb-8">
        <Tabs
          tourId="library-tabs"
          idPrefix="library"
          label={it.library.title}
          value={tab}
          onChange={setTab}
          tabs={[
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
        {tab === 'later' && <WatchLaterTab />}
        {tab === 'watched' && <WatchedTab />}
        {tab === 'stats' && <StatsTab />}
      </div>
    </div>
  )
}
