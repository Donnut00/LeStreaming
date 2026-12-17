import type { CatalogPage, MetaPreview } from '@shared/types'

export interface RowState {
  items: MetaPreview[]
  skip: number
  hasMore: boolean
  status: 'idle' | 'loading' | 'error'
}

export type RowAction =
  | { type: 'loadStart' }
  | { type: 'loadOk'; page: CatalogPage }
  | { type: 'loadFail' }
  | { type: 'reset' }

export const initialRowState: RowState = { items: [], skip: 0, hasMore: true, status: 'idle' }

/** Maximum poster cards kept in the DOM per row. */
export const MAX_DOM_CARDS = 200

/** Cards the DOM window slides by on "show more" / "show previous". */
export const WINDOW_STEP = 100

export interface WindowStepTarget {
  nextStart: number
  /** Index in the full list of the card to bring into view after the window moves. */
  anchorIndex: number
  align: 'start' | 'end'
}

/** Next window start plus the card to keep in view (first new card going forward, last new card going back). */
export function computeNextWindowStep(
  clampedStart: number,
  total: number,
  direction: 'next' | 'prev'
): WindowStepTarget | null {
  if (direction === 'next') {
    const prevEnd = Math.min(total, clampedStart + MAX_DOM_CARDS)
    if (prevEnd >= total) return null
    return { nextStart: Math.min(total - MAX_DOM_CARDS, clampedStart + WINDOW_STEP), anchorIndex: prevEnd, align: 'start' }
  }
  if (clampedStart <= 0) return null
  return { nextStart: Math.max(0, clampedStart - WINDOW_STEP), anchorIndex: clampedStart - 1, align: 'end' }
}

/** scrollLeft that aligns a card to the scroller's start (after left padding) or end (before right padding), clamped. */
export function computeWindowScrollLeft(params: {
  scrollLeft: number
  clientWidth: number
  scrollWidth: number
  scrollerLeft: number
  cardLeft: number
  cardWidth: number
  padLeft: number
  padRight: number
  align: 'start' | 'end'
}): number {
  const { scrollLeft, clientWidth, scrollWidth, scrollerLeft, cardLeft, cardWidth, padLeft, padRight, align } = params
  const cardOffset = scrollLeft + (cardLeft - scrollerLeft)
  const raw = align === 'start' ? cardOffset - padLeft : cardOffset + cardWidth - clientWidth + padRight
  return Math.max(0, Math.min(raw, Math.max(0, scrollWidth - clientWidth)))
}

/** Paging reducer: dedupes by id; trusts main's nextSkip and stops if it fails to advance. */
export function rowReducer(state: RowState, action: RowAction): RowState {
  switch (action.type) {
    case 'reset':
      return initialRowState
    case 'loadStart':
      return state.status === 'loading' || !state.hasMore ? state : { ...state, status: 'loading' }
    case 'loadFail':
      return { ...state, status: 'error' }
    case 'loadOk': {
      if (action.page.failed) return { ...state, status: 'error' }
      const seen = new Set(state.items.map((i) => i.id))
      const fresh = action.page.items.filter((i) => !seen.has(i.id) && seen.add(i.id))
      const advanced = action.page.nextSkip > state.skip
      const hasMore = action.page.hasMore && fresh.length > 0 && advanced
      return {
        items: [...state.items, ...fresh],
        skip: advanced ? action.page.nextSkip : state.skip,
        hasMore,
        status: 'idle'
      }
    }
  }
}
