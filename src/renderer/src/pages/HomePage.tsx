import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Clapperboard } from 'lucide-react'
import { it } from '@shared/i18n/it'
import type { MetaPreview } from '@shared/types'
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

export function HomePage(): JSX.Element {
  const navigate = useNavigate()
  const rows = useAsync(() => api().catalogsListRows(), [], ['addons:changed'])
  const cont = useAsync(() => api().libraryGetContinueWatching(), [], ['library:changed', 'addons:changed'])
  const later = useAsync(() => api().libraryGetWatchLater(), [], ['library:changed'])
  const [hero, setHero] = useState<MetaPreview | undefined | null>(undefined)
  const [settled, setSettled] = useState<Record<string, { count: number; isError: boolean }>>({})
  const [retryKey, setRetryKey] = useState(0)

  const firstKey = rows.data?.[0]?.key
  useEffect(() => {
    if (rows.data === undefined) return
    setSettled({})
    setHero(firstKey ? undefined : null)
  }, [firstKey, rows.data])

  const handleRetry = useCallback(() => {
    setRetryKey((k) => k + 1)
    setSettled({})
    setHero(undefined)
    rows.reload()
  }, [rows])

  const handleFirstPage = useCallback((items: MetaPreview[]) => {
    setHero(items.find((i) => i.background) ?? items[0] ?? null)
  }, [])

  const handleRowSettled = useCallback((rowKey: string, count: number, isError: boolean) => {
    setSettled((prev) => {
      const cur = prev[rowKey]
      if (cur && cur.count === count && cur.isError === isError) return prev
      return { ...prev, [rowKey]: { count, isError } }
    })
  }, [])

  const noRows = rows.data !== undefined && rows.data.length === 0
  const allRowsEmpty =
    rows.data !== undefined &&
    rows.data.length > 0 &&
    Object.keys(settled).length >= rows.data.length &&
    Object.values(settled).every((s) => s.count === 0)
  const anyRowError = Object.values(settled).some((s) => s.isError)

  return (
    <div className="mx-auto flex max-w-[110rem] flex-col gap-10">
      {rows.error && !rows.data ? (
        <EmptyState
          icon={<Clapperboard className="h-14 w-14" />}
          title={it.row.error}
          body={rows.error}
          action={<Button variant="primary" onClick={handleRetry}>{it.common.retry}</Button>}
        />
      ) : noRows ? (
        <EmptyState
          icon={<Clapperboard className="h-14 w-14" />}
          title={it.home.emptyTitle}
          body={it.home.emptyBody}
          action={
            <div className="flex flex-wrap justify-center gap-3">
              <Button variant="primary" onClick={handleRetry}>{it.common.retry}</Button>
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
        {allRowsEmpty && (
          <EmptyState
            icon={<Clapperboard className="h-14 w-14" />}
            title={anyRowError ? it.row.error : it.home.unavailableTitle}
            body={it.home.unavailableBody}
            action={
              <div className="flex flex-wrap justify-center gap-3">
                <Button variant="primary" onClick={handleRetry}>{it.common.retry}</Button>
                <Button onClick={() => navigate('/settings/addons')}>{it.home.openAddons}</Button>
              </div>
            }
          />
        )}
        {rows.data?.map((r, i) => (
          <CatalogRowView
            key={`${r.key}:${retryKey}`}
            row={r}
            eager={i === 0}
            onFirstPage={i === 0 ? handleFirstPage : undefined}
            onSettled={handleRowSettled}
          />
        ))}
      </div>
    </div>
  )
}
