import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { it } from '@shared/i18n/it'
import { clampCoachBubble, useFocusTrap, type BoxRect, type BubblePosition } from '../lib/focusTrap'
import { TOURS } from '../lib/tours'
import { useSettings } from '../store/settingsStore'
import { useTour } from '../store/tourStore'
import { Button } from './ui/Button'

function findTarget(id: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-tour="${id}"]`)
}

/** Lightweight coach-mark: dims the page, highlights a [data-tour] element and shows a focus-trapped bubble. */
export function CoachMarks(): JSX.Element | null {
  const { tourId, index, next, stop } = useTour()
  const update = useSettings((s) => s.update)
  const seen = useSettings((s) => s.settings.tutorials.seen)
  const [rect, setRect] = useState<BoxRect | null>(null)
  const [domTick, setDomTick] = useState(0)
  const [bubblePos, setBubblePos] = useState<BubblePosition | null>(null)
  const bubbleRef = useRef<HTMLDivElement>(null)

  const steps = tourId ? (TOURS[tourId] ?? []) : []
  // Re-evaluate targets when DOM changes (e.g. DetailPage finishes loading).
  void domTick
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

  // Wait for lazy targets to mount without prematurely marking the tour seen.
  useEffect(() => {
    if (!tourId || step) return
    const obs = new MutationObserver(() => setDomTick((t) => t + 1))
    obs.observe(document.body, { childList: true, subtree: true })
    return () => obs.disconnect()
  }, [tourId, step])

  useLayoutEffect(() => {
    if (!step) {
      setRect(null)
      setBubblePos(null)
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

  useLayoutEffect(() => {
    if (!rect) return
    const updateBubble = (): void => {
      const box = bubbleRef.current?.getBoundingClientRect()
      const size = box && box.width > 0 ? { width: box.width, height: box.height } : { width: 416, height: 240 }
      setBubblePos(clampCoachBubble(rect, size, { width: window.innerWidth, height: window.innerHeight }))
    }
    updateBubble()
    window.addEventListener('resize', updateBubble)
    return () => window.removeEventListener('resize', updateBubble)
  }, [rect, step])

  useFocusTrap(bubbleRef, Boolean(tourId && step && rect), stop)

  if (!tourId || !step || !rect) return null
  const isLast = position === available.length - 1
  const pos = bubblePos ?? clampCoachBubble(rect, { width: 416, height: 240 }, { width: window.innerWidth, height: window.innerHeight })

  return (
    <div className="fixed inset-0 z-[70]" role="dialog" aria-modal="true" aria-live="polite">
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
        ref={bubbleRef}
        tabIndex={-1}
        className="absolute w-[26rem] max-w-[calc(100vw-2rem)] animate-fade-in overflow-y-auto rounded-2xl bg-white p-6 text-black shadow-2xl outline-none"
        style={{ top: pos.top, left: pos.left, maxHeight: pos.maxHeight }}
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
