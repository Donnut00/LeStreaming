import { useEffect, useLayoutEffect, useState } from 'react'
import { it } from '@shared/i18n/it'
import { TOURS } from '../lib/tours'
import { useSettings } from '../store/settingsStore'
import { useTour } from '../store/tourStore'
import { Button } from './ui/Button'

interface Rect {
  top: number
  left: number
  width: number
  height: number
}

function findTarget(id: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-tour="${id}"]`)
}

/** Lightweight coach-mark: dims the page, highlights a [data-tour] element and shows a bubble. */
export function CoachMarks(): JSX.Element | null {
  const { tourId, index, next, stop } = useTour()
  const update = useSettings((s) => s.update)
  const seen = useSettings((s) => s.settings.tutorials.seen)
  const [rect, setRect] = useState<Rect | null>(null)

  const steps = tourId ? (TOURS[tourId] ?? []) : []
  // Only steps whose target is on the page right now.
  const available = steps.filter((s) => findTarget(s.target))
  const step = tourId ? steps.slice(index).find((s) => findTarget(s.target)) : undefined
  const position = step ? available.indexOf(step) : -1

  const finish = (neverAgain: boolean): void => {
    if (!tourId) return
    const id = tourId
    stop()
    void update({
      tutorials: { seen: { ...seen, [id]: true }, ...(neverAgain ? { enabled: false } : {}) }
    }).catch(() => undefined)
  }

  useLayoutEffect(() => {
    if (!step) {
      setRect(null)
      return
    }
    const el = findTarget(step.target)
    if (!el) return
    el.scrollIntoView({ block: 'center', behavior: 'instant' as ScrollBehavior })
    const measure = (): void => {
      const r = el.getBoundingClientRect()
      setRect({ top: r.top, left: r.left, width: r.width, height: r.height })
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [step])

  useEffect(() => {
    if (tourId && !step) finish(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tourId, step])

  if (!tourId || !step || !rect) return null
  const isLast = position === available.length - 1
  const below = rect.top + rect.height + 280 < window.innerHeight
  const bubbleTop = below ? rect.top + rect.height + 16 : Math.max(16, rect.top - 16)
  const bubbleLeft = Math.min(Math.max(16, rect.left), window.innerWidth - 440)

  return (
    <div className="fixed inset-0 z-[70]" role="dialog" aria-live="polite">
      <div
        className="pointer-events-none absolute rounded-2xl transition-all duration-300"
        style={{
          top: rect.top - 8,
          left: rect.left - 8,
          width: rect.width + 16,
          height: rect.height + 16,
          boxShadow: '0 0 0 9999px rgba(0,0,0,0.72), 0 0 0 4px #ffffff'
        }}
      />
      <div
        className="absolute w-[26rem] max-w-[calc(100vw-2rem)] animate-fade-in rounded-2xl bg-white p-6 text-black shadow-2xl"
        style={{ top: bubbleTop, left: bubbleLeft, transform: below ? undefined : 'translateY(-100%)' }}
      >
        <p className="mb-5 text-xl font-medium leading-snug">{step.text}</p>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => finish(true)}
            className="rounded-lg px-2 py-2 text-base font-medium text-neutral-600 underline hover:text-black"
          >
            {it.tour.never}
          </button>
          {isLast ? (
            <Button variant="primary" onClick={() => finish(false)}>{it.tour.gotIt}</Button>
          ) : (
            <Button variant="primary" onClick={next}>{it.tour.next}</Button>
          )}
        </div>
        <div className="mt-3 text-center text-base text-neutral-500">{position + 1} / {available.length}</div>
      </div>
    </div>
  )
}
