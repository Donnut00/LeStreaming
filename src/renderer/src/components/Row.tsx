import { useCallback, useEffect, useReducer, useRef, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { it } from '@shared/i18n/it'
import type { CatalogRow, MetaPreview } from '@shared/types'
import { api } from '../lib/api'
import { allowsAllGenres, defaultGenreForRow, genreLabelIt } from '../lib/genres'
import { initialRowState, MAX_DOM_CARDS, rowReducer } from '../lib/rowState'
import { Button } from './ui/Button'
import { PosterCard, PosterSkeleton } from './PosterCard'

interface ScrollRowProps {
  title: string
  headerExtra?: ReactNode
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
}

const NEAR_END_PX = 700
const QUICK_GENRE_CHIPS = 7

function cleanRowTitle(title: string): string {
  return title.replace(/\s*·\s*Cinemeta$/i, '').trim()
}

/** Horizontal scroller: wheel -> horizontal, pointer-capture drag, edge arrows, skeletons, error state. */
export function ScrollRow({
  title,
  headerExtra,
  children,
  onNearEnd,
  loading,
  error,
  onRetry,
  tourId,
  contentKey,
  resetScrollKey
}: ScrollRowProps): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const leftBtnRef = useRef<HTMLButtonElement>(null)
  const rightBtnRef = useRef<HTMLButtonElement>(null)
  const [canLeft, setCanLeft] = useState(false)
  const [canRight, setCanRight] = useState(true)
  const drag = useRef({ active: false, pointerId: -1, moved: false, suppressClick: false, startX: 0, startLeft: 0 })
  const nearEndRef = useRef(onNearEnd)
  nearEndRef.current = onNearEnd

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

  useEffect(() => {
    check()
  }, [check, contentKey, loading])

  useEffect(() => {
    if (resetScrollKey !== undefined && ref.current) {
      ref.current.scrollLeft = 0
      check()
    }
  }, [resetScrollKey, check])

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
    el.scrollBy({ left: dir * el.clientWidth * 0.85, behavior: 'smooth' })
  }

  return (
    <section className="group/row relative" data-tour={tourId}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-[1.375rem] font-semibold tracking-tight text-ink-primary">
          {cleanRowTitle(title)}
        </h2>
        {headerExtra}
      </div>
      <div className="relative">
        {canLeft && (
          <button
            ref={leftBtnRef}
            type="button"
            aria-label={it.row.scrollLeft}
            onClick={() => scrollByPage(-1)}
            className="absolute -left-[var(--gutter)] bottom-10 top-1.5 z-20 flex w-12 items-center justify-center rounded-l-lg bg-gradient-to-r from-canvas/95 via-canvas/65 to-transparent text-ink-primary opacity-0 transition duration-150 ease-out hover:opacity-100 focus-visible:opacity-100 group-hover/row:opacity-100"
          >
            <ChevronLeft className="h-8 w-8" aria-hidden="true" />
          </button>
        )}
        <div
          ref={ref}
          tabIndex={-1}
          onScroll={check}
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
          className="no-scrollbar -ml-1.5 -mr-[var(--gutter)] flex cursor-grab gap-4 overflow-x-auto pb-3 pl-1.5 pr-[var(--gutter)] pt-1.5 outline-none active:cursor-grabbing"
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
            className="absolute -right-[var(--gutter)] bottom-10 top-1.5 z-20 flex w-12 items-center justify-center rounded-r-lg bg-gradient-to-l from-canvas/95 via-canvas/65 to-transparent text-ink-primary opacity-0 transition duration-150 ease-out hover:opacity-100 focus-visible:opacity-100 group-hover/row:opacity-100"
          >
            <ChevronRight className="h-8 w-8" aria-hidden="true" />
          </button>
        )}
      </div>
    </section>
  )
}

interface GenreSelectorProps {
  genres: string[]
  selected: string | undefined
  allowAll: boolean
  rowTitle: string
  onSelect: (genre: string | undefined) => void
}

function GenreSelector({ genres, selected, allowAll, rowTitle, onSelect }: GenreSelectorProps): JSX.Element {
  const quick = genres.slice(0, QUICK_GENRE_CHIPS)
  const extra = genres.slice(QUICK_GENRE_CHIPS)
  const selectedInExtra = selected !== undefined && extra.includes(selected)

  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={`${it.row.genreFilter}: ${rowTitle}`}>
      {allowAll && (
        <button
          type="button"
          aria-pressed={selected === undefined}
          onClick={() => onSelect(undefined)}
          className={`min-h-[38px] whitespace-nowrap rounded-md border px-3 py-1.5 text-sm transition duration-150 ease-out ${
            selected === undefined
              ? 'border-transparent bg-[#F5F5F4] font-semibold text-[#0D0D0E]'
              : 'border-line bg-white/[0.06] font-medium text-ink-muted hover:bg-white/[0.12] hover:text-ink-primary'
          }`}
        >
          {it.row.allGenres}
        </button>
      )}
      {quick.map((g) => (
        <button
          key={g}
          type="button"
          aria-pressed={selected === g}
          onClick={() => onSelect(g)}
          className={`min-h-[38px] whitespace-nowrap rounded-md border px-3 py-1.5 text-sm transition duration-150 ease-out ${
            selected === g
              ? 'border-transparent bg-[#F5F5F4] font-semibold text-[#0D0D0E]'
              : 'border-line bg-white/[0.06] font-medium text-ink-muted hover:bg-white/[0.12] hover:text-ink-primary'
          }`}
        >
          {genreLabelIt(g)}
        </button>
      ))}
      {extra.length > 0 && (
        <select
          aria-label={`${it.row.moreGenres}: ${rowTitle}`}
          value={selectedInExtra ? selected : ''}
          onChange={(e) => {
            if (e.target.value) onSelect(e.target.value)
          }}
          className={`min-h-[38px] cursor-pointer rounded-md border px-3 py-1.5 text-sm transition duration-150 ease-out ${
            selectedInExtra
              ? 'border-transparent bg-[#F5F5F4] font-semibold text-[#0D0D0E]'
              : 'border-line-strong bg-elevated font-medium text-ink-primary hover:bg-panel-hover'
          }`}
        >
          <option value="" disabled>
            {it.row.moreGenres}…
          </option>
          {extra.map((g) => (
            <option key={g} value={g} className="bg-panel text-ink-primary">
              {genreLabelIt(g)}
            </option>
          ))}
        </select>
      )}
    </div>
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
  const initialGenre = defaultGenreForRow(row)
  const [selectedGenre, setSelectedGenre] = useState<string | undefined>(initialGenre)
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
          if (isInitial && !reportedFirstPage.current && selectedGenre === initialGenre) {
            onFirstPageRef.current?.([])
          }
          return
        }
        if (isInitial && !reportedFirstPage.current && selectedGenre === initialGenre) {
          reportedFirstPage.current = true
          onFirstPageRef.current?.(page.items)
        }
      })
      .catch(() => {
        if (gen !== generation.current) return
        dispatch({ type: 'loadFail' })
        if (isInitial && !reportedFirstPage.current && selectedGenre === initialGenre) {
          onFirstPageRef.current?.([])
        }
      })
  }, [row.key, selectedGenre, initialGenre])

  useEffect(() => {
    if (!inView) return
    const counter = generation
    counter.current++
    dispatch({ type: 'reset' })
    stateRef.current = initialRowState
    setWindowStart(0)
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

  if (!inView) {
    return (
      <div ref={sentinelRef} className="min-h-[20rem]">
        <h2 className="mb-4 font-display text-[1.375rem] font-semibold tracking-tight text-ink-primary">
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

  const total = state.items.length
  const clampedStart = Math.min(windowStart, Math.max(0, total - MAX_DOM_CARDS))
  const visibleItems = state.items.slice(clampedStart, clampedStart + MAX_DOM_CARDS)
  const hasPrevWindow = clampedStart > 0
  const hasNextWindow = clampedStart + MAX_DOM_CARDS < total

  const handleNearEnd = (): void => {
    if (hasNextWindow) {
      setWindowStart((w) => Math.min(total - MAX_DOM_CARDS, w + Math.floor(MAX_DOM_CARDS / 2)))
    } else if (state.status === 'idle') {
      loadMore()
    }
  }

  return (
    <ScrollRow
      title={row.title}
      headerExtra={
        genres ? (
          <GenreSelector
            genres={genres}
            selected={selectedGenre}
            allowAll={allowAll}
            rowTitle={row.title}
            onSelect={(g) => setSelectedGenre(g)}
          />
        ) : undefined
      }
      loading={state.status === 'loading'}
      error={state.status === 'error'}
      onRetry={retry}
      onNearEnd={state.status === 'idle' || hasNextWindow ? handleNearEnd : undefined}
      contentKey={visibleItems.length + clampedStart}
      resetScrollKey={selectedGenre ?? '__all__'}
    >
      {hasPrevWindow && (
        <div className="flex w-40 shrink-0 items-center justify-center md:w-44">
          <Button
            variant="secondary"
            onClick={() => setWindowStart((w) => Math.max(0, w - Math.floor(MAX_DOM_CARDS / 2)))}
          >
            {it.row.showPrev}
          </Button>
        </div>
      )}
      {visibleItems.map((m) => (
        <PosterCard key={m.id} meta={m} />
      ))}
      {hasNextWindow && (
        <div className="flex w-40 shrink-0 items-center justify-center md:w-44">
          <Button
            variant="secondary"
            onClick={() => setWindowStart((w) => Math.min(total - MAX_DOM_CARDS, w + Math.floor(MAX_DOM_CARDS / 2)))}
          >
            {it.row.showMore}
          </Button>
        </div>
      )}
    </ScrollRow>
  )
}
