import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, Film } from 'lucide-react'
import { it } from '@shared/i18n/it'
import type { MetaPreview } from '@shared/types'
import { ProgressBar } from './ui/ProgressBar'

interface Props {
  meta: Pick<MetaPreview, 'id' | 'type' | 'name' | 'poster' | 'year'>
  /** 0..100: shows a progress bar over the poster. */
  progress?: number
  watched?: boolean
  /** Small line under the title, e.g. "S2 E3". */
  sublabel?: string
  /** Detail page autoplay hint (used by "Continua a guardare"). */
  autoplayVideoId?: string
  /** Explicit resume position in seconds (respects backend Continue Watching progress). */
  autoplayResumeSec?: number
  className?: string
}

export function PosterCard({ meta, progress, watched, sublabel, autoplayVideoId, autoplayResumeSec, className = 'w-44' }: Props): JSX.Element {
  const [broken, setBroken] = useState(false)
  const showImage = !!meta.poster && !broken
  return (
    <Link
      to={`/detail/${meta.type}/${encodeURIComponent(meta.id)}`}
      state={autoplayVideoId ? { autoplayVideoId, autoplayResumeSec } : undefined}
      draggable={false}
      className={`group relative block shrink-0 rounded-xl ${className}`}
      title={meta.name}
    >
      <div className="relative aspect-[2/3] overflow-hidden rounded-xl bg-surface-2 shadow-lg ring-1 ring-white/10 transition duration-200 group-hover:scale-[1.04] group-hover:ring-2 group-hover:ring-white/60 group-focus-visible:scale-[1.04]">
        {showImage ? (
          <img
            src={meta.poster}
            alt=""
            loading="lazy"
            draggable={false}
            onError={() => setBroken(true)}
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-gradient-to-br from-surface-2 to-surface p-4 text-center">
            <Film className="h-10 w-10 text-text-muted" />
            <span className="line-clamp-4 text-base font-semibold">{meta.name}</span>
          </div>
        )}
        {watched && (
          <span className="absolute left-2 top-2 flex items-center gap-1 rounded-lg bg-good px-2 py-1 text-[0.9rem] font-bold text-black shadow">
            <Check className="h-4 w-4" strokeWidth={3} />
            {it.common.watched}
          </span>
        )}
        {progress !== undefined && progress > 0 && (
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent p-2 pt-6">
            <ProgressBar value={progress} label={`Avanzamento: ${meta.name}`} />
          </div>
        )}
      </div>
      <div className="mt-2 px-0.5">
        <div className="line-clamp-2 text-base font-semibold leading-snug">{meta.name}</div>
        {(sublabel || meta.year) && (
          <div className="text-base text-text-muted">{sublabel ?? meta.year}</div>
        )}
      </div>
    </Link>
  )
}

export function PosterSkeleton({ className = 'w-44' }: { className?: string }): JSX.Element {
  return (
    <div className={`shrink-0 ${className}`} aria-hidden="true">
      <div className="relative aspect-[2/3] overflow-hidden rounded-xl bg-white/[0.06]">
        <div className="absolute inset-0 -translate-x-full animate-shimmer bg-gradient-to-r from-transparent via-white/10 to-transparent" />
      </div>
      <div className="mt-2 h-4 w-3/4 rounded bg-white/[0.06]" />
    </div>
  )
}
