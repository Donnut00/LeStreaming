import { useMemo } from 'react'
import { History } from 'lucide-react'
import { it } from '@shared/i18n/it'
import { api } from '../../lib/api'
import { groupHistory } from '../../lib/history'
import { useAsync } from '../../hooks/useAsync'
import { PosterCard } from '../../components/PosterCard'
import { EmptyState } from '../../components/ui/EmptyState'
import { Skeleton } from '../../components/ui/Skeleton'

export function WatchedTab(): JSX.Element {
  const q = useAsync(() => api().libraryGetHistory(), [], ['library:changed'])
  const titles = useMemo(() => groupHistory(q.data ?? []), [q.data])

  if (q.loading && !q.data) {
    return <div className="grid grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] gap-5">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="aspect-[2/3]" />)}</div>
  }
  if (titles.length === 0) {
    return <EmptyState icon={<History className="h-14 w-14" />} title={it.library.watchedEmptyTitle} body={it.library.watchedEmptyBody} />
  }
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] gap-x-5 gap-y-7">
      {titles.map((t) => (
        <PosterCard
          key={t.metaId}
          className="w-full"
          meta={{ id: t.metaId, type: t.type, name: t.title, poster: t.poster }}
          watched
          sublabel={t.type === 'series' ? it.library.episodesSeen(t.episodesWatched) : it.library.movieSeen}
        />
      ))}
    </div>
  )
}
