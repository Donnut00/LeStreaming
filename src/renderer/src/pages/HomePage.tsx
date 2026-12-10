import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Clapperboard } from 'lucide-react'
import { it } from '@shared/i18n/it'
import type { MetaPreview } from '@shared/types'
import { api } from '../lib/api'
import { percent } from '../lib/format'
import { episodeCode, videoIdToCode } from '../lib/episodes'
import { useAsync } from '../hooks/useAsync'
import { CatalogRowView, ScrollRow } from '../components/Row'
import { PosterCard, PosterSkeleton } from '../components/PosterCard'
import { LandscapeCard, LandscapeSkeleton } from '../components/LandscapeCard'
import { EmptyState } from '../components/ui/EmptyState'
import { ErrorState } from '../components/ui/ErrorState'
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

  // Only a different first row resets the Hero: a plain refresh ('addons:changed') returns a new
  // array with the same rows, which must not blank the Hero or remount/reset any row.
  const firstKey = rows.data?.[0]?.key
  const hasRows = rows.data !== undefined
  useEffect(() => {
    if (!hasRows) return
    setSettled({})
    setHero(firstKey ? undefined : null)
  }, [firstKey, hasRows])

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
    <div className="home-page flex flex-col gap-10 pb-8">
      {rows.error && !rows.data ? (
        <div className="app-container py-8">
          <ErrorState
            title={it.row.error}
            body={rows.error}
            action={<Button variant="primary" onClick={handleRetry}>{it.common.retry}</Button>}
          />
        </div>
      ) : noRows ? (
        <div className="app-container py-8">
          <EmptyState
            icon={<Clapperboard className="h-7 w-7" aria-hidden="true" />}
            title={it.home.emptyTitle}
            body={it.home.emptyBody}
            action={
              <div className="flex flex-wrap justify-center gap-3">
                <Button variant="primary" onClick={handleRetry}>{it.common.retry}</Button>
                <Button onClick={() => navigate('/settings/addons')}>{it.home.openAddons}</Button>
              </div>
            }
          />
        </div>
      ) : (
        hero === null ? null : <Hero item={hero} />
      )}

      <div className="app-container flex flex-col gap-10">
        {cont.data && cont.data.length > 0 && (
        <ScrollRow title={it.home.continueWatching} persistKey="home:continue">
          {cont.data.map((c) => {
            const rawCode = c.nextEpisode
              ? `${it.home.nextEpisode} ${episodeCode(c.nextEpisode).replace(' ', ' · ')}`
              : videoIdToCode(c.videoId)?.replace(' ', ' · ')
            const pct = c.progress ? percent(c.progress.positionSec, c.progress.durationSec) : undefined
            const resumeSec = c.nextEpisode ? 0 : c.progress ? Math.floor(c.progress.positionSec) : undefined
            return (
              <LandscapeCard
                key={`${c.meta.id}-${c.videoId}`}
                meta={c.meta}
                backdrop={c.nextEpisode?.thumbnail ?? c.meta.background ?? c.meta.poster}
                progress={pct}
                sublabel={rawCode}
                autoplayVideoId={c.nextEpisode?.id ?? c.videoId}
                autoplayResumeSec={resumeSec}
                contextMenu
              />
            )
          })}
        </ScrollRow>
      )}
      {cont.loading && !cont.data && (
        <div className="flex flex-col gap-4">
          <Skeleton className="h-7 w-52 rounded-md" />
          <div className="flex gap-4 overflow-hidden">
            {Array.from({ length: 4 }, (_, i) => <LandscapeSkeleton key={i} />)}
          </div>
        </div>
      )}

      {later.data && later.data.length > 0 && (
        <ScrollRow title={it.home.watchLater} persistKey="home:later">
          {later.data.map((m) => <PosterCard key={m.id} meta={m} contextMenu />)}
        </ScrollRow>
      )}

      <div data-tour="home-rows" className="flex flex-col gap-10">
        {rows.loading && !rows.data && (
          <div className="flex flex-col gap-4">
            <Skeleton className="h-7 w-56 rounded-md" />
            <div className="flex gap-4 overflow-hidden">
              {Array.from({ length: 8 }, (_, i) => <PosterSkeleton key={i} />)}
            </div>
          </div>
        )}
        {allRowsEmpty && (anyRowError ? (
          <ErrorState
            title={it.row.error}
            body={it.home.unavailableBody}
            action={
              <div className="flex flex-wrap justify-center gap-3">
                <Button variant="primary" onClick={handleRetry}>{it.common.retry}</Button>
                <Button onClick={() => navigate('/settings/addons')}>{it.home.openAddons}</Button>
              </div>
            }
          />
        ) : (
          <EmptyState
            icon={<Clapperboard className="h-7 w-7" aria-hidden="true" />}
            title={it.home.unavailableTitle}
            body={it.home.unavailableBody}
            action={
              <div className="flex flex-wrap justify-center gap-3">
                <Button variant="primary" onClick={handleRetry}>{it.common.retry}</Button>
                <Button onClick={() => navigate('/settings/addons')}>{it.home.openAddons}</Button>
              </div>
            }
          />
        ))}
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
    </div>
  )
}
