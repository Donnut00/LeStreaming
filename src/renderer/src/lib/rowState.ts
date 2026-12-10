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
      const fresh = action.page.items.filter((i) => !seen.has(i.id))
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
