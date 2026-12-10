import { useRef, useState } from 'react'
import { Star } from 'lucide-react'
import { it } from '@shared/i18n/it'
import type { RatingStars } from '@shared/types'

const stars = [1, 2, 3, 4, 5] as const
const sizes = {
  sm: { target: 'size-[44px]', icon: 'size-[18px]' },
  md: { target: 'size-[44px]', icon: 'size-[22px]' },
  lg: { target: 'size-[48px]', icon: 'size-[26px]' }
}

export function StarRating({ value, label, onChange, size = 'md', busy = false }: {
  value: RatingStars | null
  label: string
  onChange: (value: RatingStars) => void
  size?: keyof typeof sizes
  busy?: boolean
}): JSX.Element {
  const [preview, setPreview] = useState<RatingStars | null>(null)
  const buttons = useRef<Array<HTMLButtonElement | null>>([])
  const shown = preview ?? value ?? 0

  return (
    <div role="radiogroup" aria-label={label} aria-busy={busy} className="inline-flex max-w-full" onPointerLeave={() => setPreview(null)}>
      {stars.map((star, i) => (
        <button
          key={star}
          ref={(el) => { buttons.current[i] = el }}
          type="button"
          role="radio"
          aria-checked={value === star}
          aria-label={it.ratings.rateStars(star)}
          aria-disabled={busy || undefined}
          title={it.ratings.rateStars(star)}
          tabIndex={star === (value ?? 1) ? 0 : -1}
          className={`grid shrink-0 place-items-center rounded-lg hover:bg-white/[0.08] focus-visible:outline-offset-[-2px] ${sizes[size].target} ${star <= shown ? 'text-brand' : 'text-ink-muted'}`}
          onPointerEnter={(event) => { if (!busy && event.pointerType !== 'touch') setPreview(star) }}
          onClick={() => { if (!busy && star !== value) onChange(star) }}
          onKeyDown={(event) => {
            const delta = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1
              : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0
            if (!delta) return
            event.preventDefault()
            event.stopPropagation()
            if (busy) {
              buttons.current[i]?.focus()
              return
            }
            const next = (i + delta + stars.length) % stars.length
            buttons.current[next]?.focus()
            setPreview(null)
            if (stars[next] !== value) onChange(stars[next])
          }}
        >
          <Star aria-hidden="true" className={`${sizes[size].icon} ${star <= shown ? 'fill-current' : ''}`} />
        </button>
      ))}
    </div>
  )
}

export function RatingBadge({ value, compact = false }: { value: RatingStars; compact?: boolean }): JSX.Element {
  const label = it.ratings.savedStars(value)
  return (
    <span role="img" aria-label={label} title={label} className={`inline-flex w-fit shrink-0 items-center gap-1 text-brand ${compact ? 'rounded-md border border-line bg-elevated px-2 py-0.5 text-xs font-semibold' : ''}`}>
      {compact ? (
        <><Star aria-hidden="true" className="size-3.5 fill-current" /><span aria-hidden="true">{value}/5</span></>
      ) : stars.map((star) => (
        <Star key={star} aria-hidden="true" className={`size-4 ${star <= value ? 'fill-current' : 'text-ink-muted'}`} />
      ))}
    </span>
  )
}
