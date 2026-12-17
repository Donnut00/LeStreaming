import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, Film } from 'lucide-react'
import { it } from '@shared/i18n/it'
import type { MetaPreview, RatingScore } from '@shared/types'
import { ProgressBar } from './ui/ProgressBar'
import { Skeleton } from './ui/Skeleton'
import { useLibraryStatus } from '../store/libraryStatus'
import { useCardMenu } from './useCardMenu'
import { RatingBadge } from './ui/ScoreRating'
import { shouldInterceptPrimaryClick, useQuickRating } from './QuickRatingPopover'

interface Props {
  meta: Pick<MetaPreview, 'id' | 'type' | 'name' | 'poster' | 'year'>
  /** 0..100: shows a progress bar over the poster. */
  progress?: number
  watched?: boolean
  /** Known title score: shown under the card and used to prefill the quick-rating popover. */
  score?: RatingScore | null
  /** Small line under the title, e.g. "S2 E3". */
  sublabel?: string
  /** Detail page autoplay hint (used by "Continua a guardare"). */
  autoplayVideoId?: string
  /** Explicit resume position in seconds (respects backend Continue Watching progress). */
  autoplayResumeSec?: number
  className?: string
  /** Right-click / ContextMenu key menu (Apri scheda, Guarda dopo, Segna come visto). */
  contextMenu?: boolean
  onOpen?: () => void
}

export function PosterCard({
  meta,
  progress,
  watched,
  score,
  sublabel,
  autoplayVideoId,
  autoplayResumeSec,
  className = 'w-40 md:w-44',
  contextMenu = false,
  onOpen
}: Props): JSX.Element {
  const [broken, setBroken] = useState(false)
  const menu = useCardMenu(meta, contextMenu, onOpen)
  const status = useLibraryStatus(watched === undefined && meta.type === 'movie' ? meta.id : undefined)
  const isWatched = watched ?? (meta.type === 'movie' && Boolean(status?.watched))
  const showImage = !!meta.poster && !broken
  const detailTo = `/detail/${meta.type}/${encodeURIComponent(meta.id)}`
  const linkState = autoplayVideoId ? { autoplayVideoId, autoplayResumeSec } : undefined
  const quickRating = useQuickRating({ meta, detailTo, linkState, onOpen })
  return (
    <>
    <Link
      to={detailTo}
      state={linkState}
      onClick={(e) => {
        if (isWatched && shouldInterceptPrimaryClick(e)) {
          e.preventDefault()
          quickRating.open(e.currentTarget)
          return
        }
        onOpen?.()
      }}
      draggable={false}
      className={`group relative block shrink-0 rounded-lg ${className}`}
      title={meta.name}
      onContextMenu={contextMenu ? menu.onContextMenu : undefined}
      onKeyDown={contextMenu ? menu.onKeyDown : undefined}
    >
      <div className="relative aspect-[2/3] overflow-hidden rounded-lg border border-line bg-elevated transition duration-150 ease-out group-hover:scale-[1.03] group-hover:border-white/40 group-focus-visible:scale-[1.03] group-focus-visible:border-white/40">
        {showImage ? (
          <img
            src={meta.poster}
            alt=""
            loading="lazy"
            width={264}
            height={396}
            draggable={false}
            onError={() => setBroken(true)}
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-gradient-to-br from-elevated to-panel p-4 text-center">
            <Film className="h-9 w-9 text-ink-subtle" aria-hidden="true" />
            <span className="line-clamp-4 font-display text-sm font-semibold text-ink-primary">{meta.name}</span>
          </div>
        )}
        {isWatched && (
          <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-md border border-brand/35 transition-colors group-hover:border-brand/60 bg-canvas/90 px-2 py-0.5 text-xs font-semibold text-semantic-good">
            <Check className="h-3.5 w-3.5" strokeWidth={2.5} aria-hidden="true" />
            {it.common.watched}
          </span>
        )}
        {progress !== undefined && progress > 0 && (
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent p-2.5 pt-6">
            <ProgressBar value={progress} label={`Avanzamento: ${meta.name}`} />
          </div>
        )}
      </div>
      <div className="mt-2.5 px-0.5">
        <div className="line-clamp-2 font-display text-base font-semibold leading-snug text-ink-primary">
          {meta.name}
        </div>
        {(sublabel || meta.year) && (
          <div
            className={`mt-0.5 truncate text-sm text-ink-muted ${!sublabel && meta.year ? 'font-mono tabular-nums' : ''}`}
          >
            {sublabel ?? meta.year}
          </div>
        )}
        {score != null && <div className="mt-1.5"><RatingBadge value={score} /></div>}
      </div>
    </Link>
    {menu.popup}
    {quickRating.popup}
    </>
  )
}

export function PosterSkeleton({ className = 'w-40 md:w-44' }: { className?: string }): JSX.Element {
  return (
    <div className={`shrink-0 ${className}`} aria-hidden="true">
      <Skeleton className="aspect-[2/3] w-full rounded-lg" />
      <Skeleton className="mt-2.5 h-4 w-3/4 rounded-md" />
    </div>
  )
}
