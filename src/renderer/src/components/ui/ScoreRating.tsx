import { useEffect, useState, type CSSProperties } from 'react'
import { Star } from 'lucide-react'
import { it } from '@shared/i18n/it'
import { DEFAULT_SCORE, MAX_SCORE, MIN_SCORE, SCORE_STEP } from '@shared/ratingScore'
import type { RatingScore } from '@shared/types'
import { clampScore, formatScore, scoreForKey, stepScore } from '../../lib/ratings'
import './scoreRating.css'

const stepButton = 'min-h-[44px] min-w-[44px] touch-manipulation whitespace-nowrap rounded-lg border border-line-strong px-1.5 text-sm font-semibold tabular-nums text-ink-primary hover:bg-panel-hover disabled:opacity-50'

export function ScoreRating({ value, label, onSave, onRemove, onDirtyChange, compact = false, busy = false }: {
  value: RatingScore | null
  label: string
  onSave: (value: RatingScore) => void
  onRemove?: () => void
  onDirtyChange?: (dirty: boolean) => void
  compact?: boolean
  busy?: boolean
}): JSX.Element {
  const normalizedValue = value !== null ? clampScore(value) : null
  const initial = normalizedValue ?? DEFAULT_SCORE
  const [draft, setDraft] = useState<RatingScore>(initial)
  useEffect(() => setDraft(normalizedValue ?? DEFAULT_SCORE), [normalizedValue])
  const dirty = draft !== initial
  useEffect(() => {
    onDirtyChange?.(dirty)
  }, [dirty, onDirtyChange])
  const formatted = formatScore(draft)
  const fill = `${(draft - MIN_SCORE) / (MAX_SCORE - MIN_SCORE) * 100}%`
  const canSave = !busy && draft !== normalizedValue

  return (
    <div role="group" aria-label={label} aria-busy={busy} className="min-w-0">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span aria-hidden="true" className={`font-mono font-semibold leading-tight tabular-nums text-ink-primary ${compact ? 'text-2xl' : 'text-3xl'}`}>
          {formatted}<span className="ml-1 text-sm font-normal text-ink-muted">/10</span>
        </span>
        {value === null && <span className="text-sm text-ink-muted">{it.ratings.unrated}</span>}
      </div>
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2">
        <button type="button" className={stepButton} aria-label={it.ratings.decrease} disabled={busy || draft === MIN_SCORE} onClick={() => setDraft((score) => stepScore(score, -1))}>−0,01</button>
        <input
          type="range"
          name="score"
          aria-label={label}
          aria-valuetext={it.ratings.scoreOutOfTen(formatted)}
          min={MIN_SCORE}
          max={MAX_SCORE}
          step={SCORE_STEP}
          value={draft}
          disabled={busy}
          className="score-rating-range min-w-0 rounded-lg"
          style={{ '--score-fill': fill } as CSSProperties}
          onChange={(event) => setDraft(clampScore(event.currentTarget.valueAsNumber))}
          onKeyDown={(event) => {
            const next = scoreForKey(draft, event.key)
            if (next === undefined) return
            event.preventDefault()
            event.stopPropagation()
            setDraft(next)
          }}
        />
        <button type="button" className={stepButton} aria-label={it.ratings.increase} disabled={busy || draft === MAX_SCORE} onClick={() => setDraft((score) => stepScore(score, 1))}>+0,01</button>
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
        <button
          type="button"
          aria-disabled={!canSave}
          className={`min-h-[44px] touch-manipulation whitespace-nowrap rounded-lg px-3 text-sm font-semibold ${canSave ? 'bg-brand text-brand-ink hover:bg-brand-hover' : 'cursor-default bg-elevated text-ink-muted'}`}
          onClick={() => { if (canSave) onSave(draft) }}
        >
          {busy ? it.ratings.saving : it.ratings.save}
        </button>
        {onRemove && value !== null && (
          <button type="button" className="min-h-[44px] touch-manipulation rounded-lg px-3 text-sm font-semibold text-ink-muted hover:bg-panel-hover hover:text-ink-primary disabled:opacity-50" disabled={busy} onClick={onRemove}>
            {it.ratings.remove}
          </button>
        )}
      </div>
    </div>
  )
}

export function RatingBadge({ value }: { value: RatingScore }): JSX.Element {
  const formatted = formatScore(value)
  const label = it.ratings.savedScore(formatted)
  return (
    <span role="img" aria-label={label} title={label} className="inline-flex w-fit shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-line bg-elevated px-2 py-0.5 text-xs font-semibold tabular-nums text-ink-primary">
      <Star aria-hidden="true" className="size-3.5 fill-current text-brand" />
      <span aria-hidden="true">{formatted}</span>
    </span>
  )
}
