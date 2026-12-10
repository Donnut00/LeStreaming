import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Clapperboard } from 'lucide-react'
import { it } from '@shared/i18n/it'
import type { CatalogRow, MetaPreview } from '@shared/types'
import { api } from '../lib/api'
import { percent } from '../lib/format'
import { episodeLongLabel, videoIdToLongLabel } from '../lib/episodes'
import { useAsync } from '../hooks/useAsync'
import { CatalogRowView, ScrollRow } from '../components/Row'
import { PosterCard, PosterSkeleton } from '../components/PosterCard'
import { EmptyState } from '../components/ui/EmptyState'
import { Skeleton } from '../components/ui/Skeleton'
import { Button } from '../components/ui/Button'
import { Hero } from './home/Hero'

function useHeroItem(rows: CatalogRow[] | undefined): MetaPreview | undefined | null {
  const [item, setItem] = useState<MetaPreview | undefined | null>(undefined)
  const firstKey = rows?.[0]?.key
  useEffect(() => {
    if (rows === undefined) return
    if (!firstKey) {
      setItem(null)
      return
    }
    let alive = true
    api()
      .catalogsLoadPage(firstKey, 0)
      .then((p) => {
        if (!alive) return
        setItem(p.items.find((i) => i.background) ?? p.items[0] ?? null)
      })
      .catch(() => alive && setItem(null))
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstKey, rows === undefined])
  return item
}

export function HomePage(): JSX.Element {
  const navigate = useNavigate()
  const rows = useAsync(() => api().catalogsListRows(), [], ['addons:changed'])
  const cont = useAsync(() => api().libraryGetContinueWatching(), [], ['library:changed', 'addons:changed'])
  const later = useAsync(() => api().libraryGetWatchLater(), [], ['library:changed'])
  const hero = useHeroItem(rows.data)

  const noRows = rows.data !== undefined && rows.data.length === 0

  return (
    <div className="mx-auto flex max-w-[110rem] flex-col gap-10">
      {rows.error && !rows.data ? (
        <EmptyState
          icon={<Clapperboard className="h-14 w-14" />}
          title={it.row.error}
          body={rows.error}
          action={<Button variant="primary" onClick={rows.reload}>{it.common.retry}</Button>}
        />
      ) : noRows ? (
        <EmptyState
          icon={<Clapperboard className="h-14 w-14" />}
          title={it.home.emptyTitle}
          body={it.home.emptyBody}
          action={
            <div className="flex flex-wrap justify-center gap-3">
              <Button variant="primary" onClick={rows.reload}>{it.common.retry}</Button>
              <Button onClick={() => navigate('/settings/addons')}>{it.home.openAddons}</Button>
            </div>
          }
        />
      ) : (
        hero === null ? null : <Hero item={hero} />
      )}

      {cont.data && cont.data.length > 0 && (
        <ScrollRow title={it.home.continueWatching}>
          {cont.data.map((c) => {
            const code = c.nextEpisode
              ? `${it.home.nextEpisode} ${episodeLongLabel(c.nextEpisode)}`
              : videoIdToLongLabel(c.videoId)
            const pct = c.progress ? percent(c.progress.positionSec, c.progress.durationSec) : undefined
            const resumeSec = c.nextEpisode ? 0 : c.progress ? Math.floor(c.progress.positionSec) : undefined
            return (
              <PosterCard
                key={`${c.meta.id}-${c.videoId}`}
                meta={c.meta}
                progress={pct}
                sublabel={code}
                autoplayVideoId={c.nextEpisode?.id ?? c.videoId}
                autoplayResumeSec={resumeSec}
              />
            )
          })}
        </ScrollRow>
      )}
      {cont.loading && !cont.data && (
        <div className="flex gap-4">{Array.from({ length: 6 }, (_, i) => <PosterSkeleton key={i} />)}</div>
      )}

      {later.data && later.data.length > 0 && (
        <ScrollRow title={it.home.watchLater}>
          {later.data.map((m) => <PosterCard key={m.id} meta={m} />)}
        </ScrollRow>
      )}

      <div data-tour="home-rows" className="flex flex-col gap-10">
        {rows.loading && !rows.data && (
          <>
            <Skeleton className="h-8 w-64" />
            <div className="flex gap-4">{Array.from({ length: 8 }, (_, i) => <PosterSkeleton key={i} />)}</div>
          </>
        )}
        {rows.data?.map((r) => <CatalogRowView key={r.key} row={r} />)}
      </div>
    </div>
  )
}
