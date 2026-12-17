import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { it } from '@shared/i18n/it'
import type { CatalogRow, MetaPreview } from '@shared/types'
import { api } from '../lib/api'
import { allowsAllGenres, resolveRowGenre } from '../lib/genres'
import {
  computeNextWindowStep,
  computeWindowScrollLeft,
  initialRowState,
  MAX_DOM_CARDS,
  rowReducer
} from '../lib/rowState'
import { useGenreFilters } from '../store/genreFilters'
import { Button } from './ui/Button'
import { GenreFilter } from './GenreFilter'
import { PosterCard, PosterSkeleton } from './PosterCard'

type ScrollApi = { el: HTMLDivElement | null; setScrollLeft: (left: number) => void }

interface ScrollRowProps {
  title: string
  /** Replaces the default <h2> title (e.g. person heading with photo). */
  header?: ReactNode
  headerExtra?: ReactNode
  /** Remembers the horizontal scroll offset under this key while the session lasts. */
  persistKey?: string
  children: ReactNode
  /** Called when the user nears the end of the scroller. */
  onNearEnd?: () => void
  loading?: boolean
  error?: boolean
  onRetry?: () => void
  tourId?: string
  /** Changes whenever content changes: re-checks whether more must be loaded. */
  contentKey?: number
  /** Resets horizontal scroll to 0 whenever this key changes (e.g. genre change). */
  resetScrollKey?: string | number
  /** Lets the parent reposition the scroller programmatically (internal). */
  scrollApiRef?: React.MutableRefObject<ScrollApi | null>
}

const NEAR_END_PX = 700

function cleanRowTitle(title: string): string {
  return title.replace(/\s*·\s*Cinemeta$/i, '').trim()
}

/** Horizontal scroller: wheel -> horizontal, pointer-capture drag, edge arrows, skeletons, error state. */
export function ScrollRow({
  title,
  header,
  headerExtra,
  persistKey,
  children,
  onNearEnd,
  loading,
  error,
  onRetry,
  tourId,
  contentKey,
  resetScrollKey,
  scrollApiRef
}: ScrollRowProps): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const leftBtnRef = useRef<HTMLButtonElement>(null)
  const rightBtnRef = useRef<HTMLButtonElement>(null)
  const [canLeft, setCanLeft] = useState(false)
  const [canRight, setCanRight] = useState(true)
  const drag = useRef({ active: false, pointerId: -1, moved: false, suppressClick: false, startX: 0, startLeft: 0 })
  const nearEndRef = useRef(onNearEnd)
  nearEndRef.current = onNearEnd
  // Offset to restore once enough cards are loaded (returning to Home keeps the row where it was).
  const pendingRestore = useRef(persistKey ? (useGenreFilters.getState().scroll[persistKey] ?? 0) : 0)
  const restoreTries = useRef(0)
  const lastLeft = useRef(0)
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const persistRef = useRef(persistKey)
  persistRef.current = persistKey

  const check = useCallback(() => {
    const el = ref.current
    if (!el) return
    const nextLeft = el.scrollLeft > 4
    const nextRight = el.scrollLeft + el.clientWidth < el.scrollWidth - 4
    if (!nextLeft && document.activeElement === leftBtnRef.current) {
      ;(nextRight ? rightBtnRef.current : el)?.focus({ preventScroll: true })
    }
    if (!nextRight && document.activeElement === rightBtnRef.current) {
      ;(nextLeft ? leftBtnRef.current : el)?.focus({ preventScroll: true })
    }
    setCanLeft(nextLeft)
    setCanRight(nextRight)
    if (el.scrollLeft + el.clientWidth > el.scrollWidth - NEAR_END_PX) nearEndRef.current?.()
  }, [])

  // Debounced save of the scroll offset (and a last save on unmount).
  const queueSave = useCallback(() => {
    clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(() => {
      if (persistRef.current) useGenreFilters.getState().setScroll(persistRef.current, lastLeft.current)
    }, 200)
  }, [])
  useEffect(
    () => () => {
      clearTimeout(saveTimer.current)
      if (persistRef.current && pendingRestore.current === 0) {
        useGenreFilters.getState().setScroll(persistRef.current, lastLeft.current)
      }
    },
    []
  )

  useEffect(() => {
    const el = ref.current
    if (el && pendingRestore.current > 0) {
      el.scrollLeft = pendingRestore.current
      restoreTries.current++
      // Done once reached, or when more cards stop arriving after a few attempts.
      if (el.scrollLeft >= pendingRestore.current - 2 || restoreTries.current > 12) pendingRestore.current = 0
    }
    check()
  }, [check, contentKey, loading])

  // A genre change shows a different list: start from the left (not on first mount, which may restore).
  const prevResetKey = useRef(resetScrollKey)
  useEffect(() => {
    if (prevResetKey.current === resetScrollKey) return
    prevResetKey.current = resetScrollKey
    pendingRestore.current = 0
    if (ref.current) {
      ref.current.scrollLeft = 0
      lastLeft.current = 0
      check()
    }
  }, [resetScrollKey, check])

  useLayoutEffect(() => {
    if (!scrollApiRef) return
    const setScrollLeft = (left: number): void => {
      const el = ref.current
      if (!el) return
      pendingRestore.current = 0
      const clamped = Math.max(0, Math.min(left, Math.max(0, el.scrollWidth - el.clientWidth)))
      el.scrollLeft = clamped
      lastLeft.current = clamped
      check()
    }
    scrollApiRef.current = { el: ref.current, setScrollLeft }
    return () => {
      scrollApiRef.current = null
    }
  }, [scrollApiRef, check])

  // Recalculate arrows on resize.
  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => check())
      ro.observe(el)
      return () => ro.disconnect()
    }
    window.addEventListener('resize', check)
    return () => window.removeEventListener('resize', check)
  }, [check])

  // Mouse wheel scrolls the row sideways, unless the row is already at that edge.
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const onWheel = (e: WheelEvent): void => {
      pendingRestore.current = 0
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return
      const atStart = el.scrollLeft <= 0 && e.deltaY < 0
      const atEnd = el.scrollLeft + el.clientWidth >= el.scrollWidth - 1 && e.deltaY > 0
      if (atStart || atEnd) return
      e.preventDefault()
      el.scrollLeft += e.deltaY
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  // Clear any stuck drag state on window blur or unmount.
  useEffect(() => {
    const resetDrag = (): void => {
      drag.current.active = false
      drag.current.pointerId = -1
      drag.current.moved = false
      drag.current.suppressClick = false
    }
    window.addEventListener('blur', resetDrag)
    return () => {
      window.removeEventListener('blur', resetDrag)
      resetDrag()
    }
  }, [])

  // Pointer-capture drag to scroll (only mouse primary button; keyboard clicks are never suppressed).
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    pendingRestore.current = 0
    if (e.pointerType !== 'mouse' || e.button !== 0 || !ref.current) return
    drag.current = {
      active: true,
      pointerId: e.pointerId,
      moved: false,
      suppressClick: false,
      startX: e.clientX,
      startLeft: ref.current.scrollLeft
    }
  }

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>): void => {
    const d = drag.current
    if (!d.active || d.pointerId !== e.pointerId || !ref.current) return
    const dx = e.clientX - d.startX
    if (!d.moved && Math.abs(dx) > 6) {
      d.moved = true
      try {
        e.currentTarget.setPointerCapture(e.pointerId)
      } catch {
        /* ignore capture errors on detached nodes */
      }
    }
    if (d.moved) ref.current.scrollLeft = d.startLeft - dx
  }

  const endDrag = (e: React.PointerEvent<HTMLDivElement>): void => {
    const d = drag.current
    if (!d.active || d.pointerId !== e.pointerId) return
    const didMove = d.moved
    d.active = false
    d.pointerId = -1
    d.moved = false
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId)
      } catch {
        /* ignore */
      }
    }
    if (didMove) {
      d.suppressClick = true
      setTimeout(() => {
        drag.current.suppressClick = false
      }, 0)
    }
  }

  const scrollByPage = (dir: 1 | -1): void => {
    const el = ref.current
    if (!el) return
    pendingRestore.current = 0
    el.scrollBy({ left: dir * el.clientWidth * 0.85, behavior: 'smooth' })
  }

  return (
    <section className="group/row relative" data-tour={tourId}>
      <div className="relative mb-3 flex min-w-0 flex-wrap items-center gap-x-5 gap-y-2">
        {header ?? (
          <h2 className="min-w-0 font-display text-[1.375rem] font-semibold tracking-tight text-ink-primary">
            {cleanRowTitle(title)}
          </h2>
        )}
        {headerExtra}
      </div>
      <div className="relative">
        {canLeft && (
          <button
            ref={leftBtnRef}
            type="button"
            aria-label={it.row.scrollLeft}
            onClick={() => scrollByPage(-1)}
            className="absolute left-0 bottom-10 top-1.5 z-20 flex w-14 items-center justify-start pl-1 bg-gradient-to-r from-canvas/90 via-canvas/50 to-transparent text-ink-primary opacity-0 transition-opacity duration-150 ease-out hover:from-canvas focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/70 group-hover/row:opacity-100"
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-full border border-line-strong bg-canvas/80 shadow-[0_4px_12px_rgba(0,0,0,0.5)]"><ChevronLeft className="h-6 w-6" aria-hidden="true" /></span>
          </button>
        )}
        <div
          ref={ref}
          tabIndex={-1}
          data-can-left={canLeft}
          data-can-right={canRight}
          onScroll={() => {
            if (ref.current) lastLeft.current = ref.current.scrollLeft
            queueSave()
            check()
          }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onLostPointerCapture={endDrag}
          onClickCapture={(e) => {
            if (drag.current.suppressClick) {
              e.preventDefault()
              e.stopPropagation()
              drag.current.suppressClick = false
            }
          }}
          className="row-scroller no-scrollbar -mx-2 flex select-none cursor-grab gap-4 overflow-x-auto px-2 pb-3 pt-1.5 outline-none active:cursor-grabbing"
        >
          {children}
          {loading && Array.from({ length: 8 }, (_, i) => <PosterSkeleton key={`sk${i}`} />)}
          {error && (
            <div className="flex h-44 w-72 shrink-0 flex-col items-start justify-center gap-3 rounded-lg border border-line bg-panel px-6">
              <span className="text-base font-medium text-ink-muted">{it.row.error}</span>
              {onRetry && (
                <Button onClick={onRetry} variant="secondary">
                  {it.common.retry}
                </Button>
              )}
            </div>
          )}
        </div>
        {canRight && (
          <button
            ref={rightBtnRef}
            type="button"
            aria-label={it.row.scrollRight}
            onClick={() => scrollByPage(1)}
            className="absolute right-0 bottom-10 top-1.5 z-20 flex w-14 items-center justify-end pr-1 bg-gradient-to-l from-canvas/90 via-canvas/50 to-transparent text-ink-primary opacity-0 transition-opacity duration-150 ease-out hover:from-canvas focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/70 group-hover/row:opacity-100"
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-full border border-line-strong bg-canvas/80 shadow-[0_4px_12px_rgba(0,0,0,0.5)]"><ChevronRight className="h-6 w-6" aria-hidden="true" /></span>
          </button>
        )}
      </div>
    </section>
  )
}

interface CatalogRowViewProps {
  row: CatalogRow
  /** Load immediately without waiting for viewport intersection (e.g. first row feeding Hero). */
  eager?: boolean
  onFirstPage?: (items: MetaPreview[]) => void
  onSettled?: (rowKey: string, count: number, isError: boolean) => void
}

/** A catalog row that lazy-loads when near viewport, supports genre filtering, and caps DOM cards. */
export function CatalogRowView({ row, eager = false, onFirstPage, onSettled }: CatalogRowViewProps): JSX.Element | null {
  const genres = row.genres && row.genres.length > 0 ? row.genres : undefined
  const allowAll = allowsAllGenres(row)
  // Session-persistent choice: survives leaving Home and library/addons refreshes.
  const storedGenre = useGenreFilters((s) => s.genres[row.key])
  const setStoredGenre = useGenreFilters((s) => s.setGenre)
  const selectedGenre = resolveRowGenre(row, storedGenre)
  const [inView, setInView] = useState(eager)
  const [windowStart, setWindowStart] = useState(0)
  const [state, dispatch] = useReducer(rowReducer, initialRowState)
  const stateRef = useRef(state)
  stateRef.current = state
  const sentinelRef = useRef<HTMLDivElement>(null)
  const onFirstPageRef = useRef(onFirstPage)
  onFirstPageRef.current = onFirstPage
  const onSettledRef = useRef(onSettled)
  onSettledRef.current = onSettled
  const reportedFirstPage = useRef(false)
  // Bumped on every (re)mount / row or genre change so late responses of a previous run are ignored.
  const generation = useRef(0)
  const scrollApiRef = useRef<ScrollApi | null>(null)
  // Card to bring into view once the window has slid (set by show more / show previous).
  const pendingAnchorRef = useRef<{
    targetStart: number
    anchorIndex: number
    align: 'start' | 'end'
    restoreKeyboardFocus: boolean
  } | null>(null)

  useEffect(() => {
    if (inView) return
    const el = sentinelRef.current
    if (!el || typeof IntersectionObserver === 'undefined') {
      setInView(true)
      return
    }
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setInView(true)
          obs.disconnect()
        }
      },
      { rootMargin: '400px 0px' }
    )
    obs.observe(el)
    return () => obs.disconnect()
  }, [inView])

  const loadMore = useCallback(() => {
    const s = stateRef.current
    if (s.status === 'loading' || !s.hasMore) return
    const gen = generation.current
    const isInitial = s.skip === 0
    dispatch({ type: 'loadStart' })
    stateRef.current = { ...s, status: 'loading' }
    api()
      .catalogsLoadPage(row.key, s.skip, selectedGenre)
      .then((page) => {
        if (gen !== generation.current) return
        dispatch({ type: 'loadOk', page })
        if (page.failed) {
          if (isInitial && !reportedFirstPage.current) {
            onFirstPageRef.current?.([])
          }
          return
        }
        if (isInitial && !reportedFirstPage.current) {
          reportedFirstPage.current = true
          onFirstPageRef.current?.(page.items)
        }
      })
      .catch(() => {
        if (gen !== generation.current) return
        dispatch({ type: 'loadFail' })
        if (isInitial && !reportedFirstPage.current) {
          onFirstPageRef.current?.([])
        }
      })
  }, [row.key, selectedGenre])

  useEffect(() => {
    if (!inView) return
    const counter = generation
    counter.current++
    dispatch({ type: 'reset' })
    stateRef.current = initialRowState
    setWindowStart(0)
    pendingAnchorRef.current = null
    loadMore()
    return () => {
      counter.current++
    }
  }, [inView, loadMore])

  useEffect(() => {
    if (!inView || state.status === 'loading') return
    onSettledRef.current?.(row.key, state.items.length, state.status === 'error')
  }, [inView, row.key, state.status, state.items.length])

  const retry = useCallback(() => loadMore(), [loadMore])

  const total = state.items.length
  const clampedStart = Math.min(windowStart, Math.max(0, total - MAX_DOM_CARDS))
  const visibleItems = state.items.slice(clampedStart, clampedStart + MAX_DOM_CARDS)
  const hasPrevWindow = clampedStart > 0
  const hasNextWindow = clampedStart + MAX_DOM_CARDS < total

  // Before paint: scroll to the anchor card so the window slide doesn't leave the view at the wrong edge.
  useLayoutEffect(() => {
    const pending = pendingAnchorRef.current
    if (!pending) return
    if (clampedStart !== pending.targetStart) return
    const cardIndex = pending.anchorIndex - clampedStart
    if (cardIndex < 0 || cardIndex >= visibleItems.length) {
      pendingAnchorRef.current = null
      return
    }
    const api = scrollApiRef.current
    const el = api?.el
    if (!api || !el) return
    // Direct children of the scroller: [prev button wrapper?] + cards + [next wrapper?] (+ skeletons/error).
    const cardEl = el.children[(hasPrevWindow ? 1 : 0) + cardIndex]
    pendingAnchorRef.current = null
    if (!(cardEl instanceof HTMLElement)) return
    const cs = getComputedStyle(el)
    const elRect = el.getBoundingClientRect()
    const cardRect = cardEl.getBoundingClientRect()
    api.setScrollLeft(
      computeWindowScrollLeft({
        scrollLeft: el.scrollLeft,
        clientWidth: el.clientWidth,
        scrollWidth: el.scrollWidth,
        scrollerLeft: elRect.left,
        cardLeft: cardRect.left,
        cardWidth: cardRect.width,
        padLeft: parseFloat(cs.paddingLeft) || 0,
        padRight: parseFloat(cs.paddingRight) || 0,
        align: pending.align
      })
    )
    // A focused edge button may make Chromium snap the scroll back; move or drop the focus.
    if (pending.restoreKeyboardFocus) {
      cardEl.focus({ preventScroll: true })
    } else {
      const active = document.activeElement
      if (active instanceof HTMLElement && el.contains(active) && active !== cardEl) {
        active.blur()
      }
    }
  }, [clampedStart, visibleItems, hasPrevWindow])

  const slideWindow = (direction: 'next' | 'prev', trigger: HTMLButtonElement): void => {
    const step = computeNextWindowStep(clampedStart, total, direction)
    if (!step) return
    // Captured now: the button may unmount on the first/last window.
    const restoreKeyboardFocus = trigger.matches(':focus-visible')
    pendingAnchorRef.current = {
      targetStart: step.nextStart,
      anchorIndex: step.anchorIndex,
      align: step.align,
      restoreKeyboardFocus
    }
    setWindowStart(step.nextStart)
  }

  if (!inView) {
    return (
      <div ref={sentinelRef} className="min-h-[20rem]">
        <h2 className="mb-3 font-display text-[1.375rem] font-semibold tracking-tight text-ink-primary">
          {cleanRowTitle(row.title)}
        </h2>
        <div className="flex gap-4 overflow-hidden">
          {Array.from({ length: 6 }, (_, i) => <PosterSkeleton key={i} />)}
        </div>
      </div>
    )
  }

  // Hide empty unfiltered rows with no genre selector; keep genre-filtered rows visible so user can pick another genre.
  if (state.status === 'idle' && state.items.length === 0 && !state.hasMore && !genres) return null

  return (
    <ScrollRow
      title={row.title}
      persistKey={row.key}
      headerExtra={
        genres ? (
          <GenreFilter
            genres={genres}
            selected={selectedGenre}
            allowAll={allowAll}
            rowTitle={cleanRowTitle(row.title)}
            onSelect={(g) => setStoredGenre(row.key, g)}
          />
        ) : undefined
      }
      loading={state.status === 'loading'}
      error={state.status === 'error'}
      onRetry={retry}
      onNearEnd={!hasNextWindow && state.status === 'idle' ? loadMore : undefined}
      contentKey={visibleItems.length + clampedStart}
      resetScrollKey={selectedGenre ?? '__all__'}
      scrollApiRef={scrollApiRef}
    >
      {hasPrevWindow && (
        <div className="flex w-40 shrink-0 items-center justify-center md:w-44">
          <Button variant="secondary" onClick={(e) => slideWindow('prev', e.currentTarget)}>
            {it.row.showPrev}
          </Button>
        </div>
      )}
      {visibleItems.map((m) => (
        <PosterCard key={m.id} meta={m} contextMenu />
      ))}
      {hasNextWindow && (
        <div className="flex w-40 shrink-0 items-center justify-center md:w-44">
          <Button variant="secondary" onClick={(e) => slideWindow('next', e.currentTarget)}>
            {it.row.showMore}
          </Button>
        </div>
      )}
    </ScrollRow>
  )
}
