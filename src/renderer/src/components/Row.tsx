import { useCallback, useEffect, useReducer, useRef, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { it } from '@shared/i18n/it'
import type { CatalogRow } from '@shared/types'
import { api } from '../lib/api'
import { initialRowState, rowReducer } from '../lib/rowState'
import { Button } from './ui/Button'
import { PosterCard, PosterSkeleton } from './PosterCard'

interface ScrollRowProps {
  title: string
  children: ReactNode
  /** Called when the user nears the end of the scroller. */
  onNearEnd?: () => void
  loading?: boolean
  error?: boolean
  onRetry?: () => void
  tourId?: string
  /** Changes whenever content changes: re-checks whether more must be loaded. */
  contentKey?: number
}

const NEAR_END_PX = 700

/** Horizontal scroller: wheel -> horizontal, drag, big arrows, skeletons, error state. */
export function ScrollRow({ title, children, onNearEnd, loading, error, onRetry, tourId, contentKey }: ScrollRowProps): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const [canLeft, setCanLeft] = useState(false)
  const [canRight, setCanRight] = useState(true)
  const drag = useRef({ active: false, moved: false, startX: 0, startLeft: 0 })
  const nearEndRef = useRef(onNearEnd)
  nearEndRef.current = onNearEnd

  const check = useCallback(() => {
    const el = ref.current
    if (!el) return
    setCanLeft(el.scrollLeft > 4)
    setCanRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4)
    if (el.scrollLeft + el.clientWidth > el.scrollWidth - NEAR_END_PX) nearEndRef.current?.()
  }, [])

  useEffect(() => {
    check()
  }, [check, contentKey, loading])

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

  // Click-and-drag to scroll.
  const onMouseDown = (e: React.MouseEvent): void => {
    if (e.button !== 0 || !ref.current) return
    drag.current = { active: true, moved: false, startX: e.clientX, startLeft: ref.current.scrollLeft }
    const move = (ev: MouseEvent): void => {
      const d = drag.current
      if (!d.active || !ref.current) return
      const dx = ev.clientX - d.startX
      if (Math.abs(dx) > 6) d.moved = true
      if (d.moved) ref.current.scrollLeft = d.startLeft - dx
    }
    const up = (): void => {
      drag.current.active = false
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }

  const scrollByPage = (dir: 1 | -1): void => {
    const el = ref.current
    if (!el) return
    el.scrollBy({ left: dir * el.clientWidth * 0.85, behavior: 'smooth' })
  }

  return (
    <section className="group/row relative" data-tour={tourId}>
      <h2 className="mb-3 px-1 text-2xl font-bold">{title}</h2>
      <div className="relative">
        {canLeft && (
          <button
            type="button"
            aria-label={it.row.scrollLeft}
            onClick={() => scrollByPage(-1)}
            className="absolute -left-2 top-0 z-20 flex h-[calc(100%-3.5rem)] w-14 items-center justify-center rounded-l-xl bg-gradient-to-r from-black/90 to-transparent text-white opacity-80 transition hover:opacity-100 focus-visible:opacity-100"
          >
            <ChevronLeft className="h-12 w-12 drop-shadow" />
          </button>
        )}
        <div
          ref={ref}
          onScroll={check}
          onMouseDown={onMouseDown}
          onClickCapture={(e) => {
            if (drag.current.moved) {
              e.preventDefault()
              e.stopPropagation()
              drag.current.moved = false
            }
          }}
          className="no-scrollbar flex cursor-grab gap-4 overflow-x-auto px-1 pb-3 pt-2 active:cursor-grabbing"
        >
          {children}
          {loading && Array.from({ length: 8 }, (_, i) => <PosterSkeleton key={`sk${i}`} />)}
          {error && (
            <div className="flex h-44 w-72 shrink-0 flex-col items-start justify-center gap-3 rounded-xl bg-white/5 px-6">
              <span className="text-lg font-semibold text-text-muted">{it.row.error}</span>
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
            type="button"
            aria-label={it.row.scrollRight}
            onClick={() => scrollByPage(1)}
            className="absolute -right-2 top-0 z-20 flex h-[calc(100%-3.5rem)] w-14 items-center justify-center rounded-r-xl bg-gradient-to-l from-black/90 to-transparent text-white opacity-80 transition hover:opacity-100 focus-visible:opacity-100"
          >
            <ChevronRight className="h-12 w-12 drop-shadow" />
          </button>
        )}
      </div>
    </section>
  )
}

/** A catalog row that lazy-loads pages (window.api.catalogsLoadPage) until hasMore=false. */
export function CatalogRowView({ row }: { row: CatalogRow }): JSX.Element | null {
  const [state, dispatch] = useReducer(rowReducer, initialRowState)
  const stateRef = useRef(state)
  stateRef.current = state
  // Bumped on every (re)mount / row change so late responses of a previous run are ignored.
  const generation = useRef(0)

  const loadMore = useCallback(() => {
    const s = stateRef.current
    if (s.status === 'loading' || !s.hasMore) return
    const gen = generation.current
    dispatch({ type: 'loadStart' })
    stateRef.current = { ...s, status: 'loading' }
    api()
      .catalogsLoadPage(row.key, s.skip)
      .then((page) => gen === generation.current && dispatch({ type: 'loadOk', page }))
      .catch(() => gen === generation.current && dispatch({ type: 'loadFail' }))
  }, [row.key])

  useEffect(() => {
    const counter = generation
    counter.current++
    dispatch({ type: 'reset' })
    stateRef.current = initialRowState
    loadMore()
    return () => {
      counter.current++
    }
  }, [loadMore])

  const retry = useCallback(() => loadMore(), [loadMore])

  // After a failure, a retry resets status via loadStart (guard allows status 'error').
  if (state.status === 'idle' && state.items.length === 0 && !state.hasMore) return null

  return (
    <ScrollRow
      title={row.title}
      loading={state.status === 'loading'}
      error={state.status === 'error'}
      onRetry={retry}
      onNearEnd={state.status === 'idle' ? loadMore : undefined}
      contentKey={state.items.length}
    >
      {state.items.map((m) => (
        <PosterCard key={m.id} meta={m} />
      ))}
    </ScrollRow>
  )
}
