import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { Star } from 'lucide-react'
import { it } from '@shared/i18n/it'
import { DEFAULT_SCORE, MAX_SCORE, MIN_SCORE, SCORE_STEP } from '@shared/ratingScore'
import type { RatingScore } from '@shared/types'
import { clampScore, formatScore, scoreForKey, startHoldRepeat, stepScore } from '../../lib/ratings'
import './scoreRating.css'

const stepButton = 'min-h-[44px] min-w-[44px] select-none touch-manipulation whitespace-nowrap rounded-lg border border-line-strong px-1.5 text-sm font-semibold tabular-nums text-ink-primary hover:bg-panel-hover aria-disabled:opacity-40 aria-disabled:cursor-not-allowed'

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
  const draftRef = useRef(draft)
  draftRef.current = draft
  const stopRepeatRef = useRef<(() => void) | null>(null)
  const ignoreNextClickRef = useRef(false)
  const clearIgnoreTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const stopRepeat = useCallback((scheduleClickReset: boolean) => {
    stopRepeatRef.current?.()
    stopRepeatRef.current = null
    if (scheduleClickReset && ignoreNextClickRef.current) {
      if (clearIgnoreTimerRef.current !== null) clearTimeout(clearIgnoreTimerRef.current)
      clearIgnoreTimerRef.current = setTimeout(() => {
        ignoreNextClickRef.current = false
        clearIgnoreTimerRef.current = null
      }, 0)
    }
  }, [])
  useEffect(() => () => {
    stopRepeat(false)
    if (clearIgnoreTimerRef.current !== null) clearTimeout(clearIgnoreTimerRef.current)
  }, [stopRepeat])
  useEffect(() => { if (busy) stopRepeat(true) }, [busy, stopRepeat])

  const applyStep = (dir: -1 | 1): boolean => {
    const next = stepScore(draftRef.current, dir)
    if (next === draftRef.current) return false
    draftRef.current = next
    setDraft(next)
    return dir < 0 ? next > MIN_SCORE : next < MAX_SCORE
  }
  const startHold = (dir: -1 | 1, e: PointerEvent<HTMLButtonElement>): void => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    if (busy || (dir < 0 ? draftRef.current <= MIN_SCORE : draftRef.current >= MAX_SCORE)) return
    stopRepeat(false)
    if (clearIgnoreTimerRef.current !== null) clearTimeout(clearIgnoreTimerRef.current)
    clearIgnoreTimerRef.current = null
    ignoreNextClickRef.current = true
    try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* capture may be unavailable */ }
    const onEnd = (): void => stopRepeat(true)
    window.addEventListener('pointerup', onEnd)
    window.addEventListener('pointercancel', onEnd)
    window.addEventListener('blur', onEnd)
    const stopTimer = startHoldRepeat(() => applyStep(dir))
    stopRepeatRef.current = () => {
      stopTimer()
      window.removeEventListener('pointerup', onEnd)
      window.removeEventListener('pointercancel', onEnd)
      window.removeEventListener('blur', onEnd)
    }
  }
  const handleStepClick = (dir: -1 | 1): void => {
    if (ignoreNextClickRef.current) {
      ignoreNextClickRef.current = false
      if (clearIgnoreTimerRef.current !== null) clearTimeout(clearIgnoreTimerRef.current)
      clearIgnoreTimerRef.current = null
      return
    }
    if (busy || (dir < 0 ? draftRef.current <= MIN_SCORE : draftRef.current >= MAX_SCORE)) return
    applyStep(dir)
  }
  useEffect(() => {
    stopRepeat(true)
    const next = normalizedValue ?? DEFAULT_SCORE
    draftRef.current = next
    setDraft(next)
  }, [normalizedValue, stopRepeat])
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
        {/* Keep focus at score limits and while busy so ContextMenu does not close on focusout. */}
        <button type="button" className={stepButton} aria-label={it.ratings.decrease} aria-disabled={busy || draft === MIN_SCORE} onPointerDown={(e) => startHold(-1, e)} onPointerUp={() => stopRepeat(true)} onPointerCancel={() => stopRepeat(true)} onLostPointerCapture={() => stopRepeat(true)} onBlur={() => stopRepeat(true)} onClick={() => handleStepClick(-1)}>−0,01</button>
        <input
          type="range"
          name="score"
          aria-label={label}
          aria-valuetext={it.ratings.scoreOutOfTen(formatted)}
          min={MIN_SCORE}
          max={MAX_SCORE}
          step={SCORE_STEP}
          value={draft}
          aria-disabled={busy}
          className="score-rating-range min-w-0 rounded-lg aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
          style={{ '--score-fill': fill } as CSSProperties}
          onChange={(event) => { if (!busy) setDraft(clampScore(event.currentTarget.valueAsNumber)) }}
          onKeyDown={(event) => {
            if (busy) return
            const next = scoreForKey(draft, event.key)
            if (next === undefined) return
            event.preventDefault()
            event.stopPropagation()
            setDraft(next)
          }}
        />
        <button type="button" className={stepButton} aria-label={it.ratings.increase} aria-disabled={busy || draft === MAX_SCORE} onPointerDown={(e) => startHold(1, e)} onPointerUp={() => stopRepeat(true)} onPointerCancel={() => stopRepeat(true)} onLostPointerCapture={() => stopRepeat(true)} onBlur={() => stopRepeat(true)} onClick={() => handleStepClick(1)}>+0,01</button>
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
          <button type="button" className="min-h-[44px] touch-manipulation rounded-lg px-3 text-sm font-semibold text-ink-muted hover:bg-panel-hover hover:text-ink-primary aria-disabled:opacity-40 aria-disabled:cursor-not-allowed" aria-disabled={busy} onClick={() => { if (!busy) onRemove() }}>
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
