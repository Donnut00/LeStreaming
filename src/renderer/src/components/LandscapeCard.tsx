import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, Film, Play } from 'lucide-react'
import { it } from '@shared/i18n/it'
import type { MetaPreview } from '@shared/types'
import { ProgressBar } from './ui/ProgressBar'
import { Skeleton } from './ui/Skeleton'
import { useLibraryStatus } from '../store/libraryStatus'
import { useCardMenu } from './useCardMenu'
import { shouldInterceptPrimaryClick, useQuickRating } from './QuickRatingPopover'

interface Props {
  meta: Pick<MetaPreview, 'id' | 'type' | 'name' | 'poster' | 'background' | 'year'>
  backdrop?: string
  progress?: number
  watched?: boolean
  sublabel?: string
  autoplayVideoId?: string
  autoplayResumeSec?: number
  className?: string
  contextMenu?: boolean
}

export function LandscapeCard({
  meta,
  backdrop,
  progress,
  watched,
  sublabel,
  autoplayVideoId,
  autoplayResumeSec,
  className = 'w-72 md:w-80',
  contextMenu = false
}: Props): JSX.Element {
  const [broken, setBroken] = useState(false)
  const menu = useCardMenu(meta, contextMenu)
  const status = useLibraryStatus(watched === undefined && meta.type === 'movie' ? meta.id : undefined)
  const isWatched = watched ?? (meta.type === 'movie' && Boolean(status?.watched))
  const imgSrc = backdrop ?? meta.background ?? meta.poster
  const showImage = !!imgSrc && !broken
  const detailTo = `/detail/${meta.type}/${encodeURIComponent(meta.id)}`
  const linkState = autoplayVideoId ? { autoplayVideoId, autoplayResumeSec } : undefined
  const quickRating = useQuickRating({ meta, detailTo, linkState })

  return (
    <>
    <Link
      to={detailTo}
      state={linkState}
      onClick={(e) => {
        if (isWatched && shouldInterceptPrimaryClick(e)) {
          e.preventDefault()
          quickRating.open(e.currentTarget)
        }
      }}
      draggable={false}
      className={`group relative block shrink-0 rounded-lg ${className}`}
      title={meta.name}
      onContextMenu={contextMenu ? menu.onContextMenu : undefined}
      onKeyDown={contextMenu ? menu.onKeyDown : undefined}
    >
      <div className="relative aspect-video overflow-hidden rounded-lg border border-line bg-elevated transition duration-150 ease-out group-hover:scale-[1.03] group-hover:border-white/40 group-focus-visible:scale-[1.03] group-focus-visible:border-white/40">
        {showImage ? (
          <img
            src={imgSrc}
            alt=""
            loading="lazy"
            width={640}
            height={360}
            draggable={false}
            onError={() => setBroken(true)}
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center gap-2.5 bg-gradient-to-br from-elevated to-panel p-4 text-center">
            <Film className="h-8 w-8 shrink-0 text-ink-subtle" aria-hidden="true" />
            <span className="line-clamp-2 font-display text-sm font-semibold text-ink-primary">{meta.name}</span>
          </div>
        )}

        <div
          className="pointer-events-none absolute right-2.5 top-2.5 flex h-9 w-9 items-center justify-center rounded-full bg-black/65 text-ink-primary opacity-0 transition duration-150 ease-out group-hover:opacity-100 group-focus-visible:opacity-100"
          aria-hidden="true"
        >
          <Play className="ml-0.5 h-4 w-4 fill-current" />
        </div>
        {isWatched && (
          <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-md border border-brand/35 transition-colors group-hover:border-brand/60 bg-canvas/90 px-2 py-0.5 text-xs font-semibold text-semantic-good">
            <Check className="h-3.5 w-3.5" strokeWidth={2.5} aria-hidden="true" />
            {it.common.watched}
          </span>
        )}

        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 via-black/60 to-transparent p-3.5 pt-10">
          <div className="truncate font-display text-base font-semibold leading-tight text-ink-primary">
            {meta.name}
          </div>
          {sublabel && (
            <div className="mt-0.5 truncate text-xs font-medium text-ink-muted">{sublabel}</div>
          )}
          {progress !== undefined && progress > 0 && (
            <div className="mt-2">
              <ProgressBar value={progress} label={`Avanzamento: ${meta.name}`} />
            </div>
          )}
        </div>
      </div>
    </Link>
    {menu.popup}
    {quickRating.popup}
    </>
  )
}

export function LandscapeSkeleton({ className = 'w-72 md:w-80' }: { className?: string }): JSX.Element {
  return (
    <div className={`shrink-0 ${className}`} aria-hidden="true">
      <Skeleton className="aspect-video w-full rounded-lg" />
    </div>
  )
}
