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

/** Paging reducer: dedupes by id; a page without new items ends the row (no endless loops). */
export function rowReducer(state: RowState, action: RowAction): RowState {
  switch (action.type) {
    case 'reset':
      return initialRowState
    case 'loadStart':
      return state.status === 'loading' || !state.hasMore ? state : { ...state, status: 'loading' }
    case 'loadFail':
      return { ...state, status: 'error' }
    case 'loadOk': {
      const seen = new Set(state.items.map((i) => i.id))
      const fresh = action.page.items.filter((i) => !seen.has(i.id))
      const hasMore = action.page.hasMore && fresh.length > 0
      return {
        items: [...state.items, ...fresh],
        skip: action.page.nextSkip > state.skip ? action.page.nextSkip : state.items.length + fresh.length,
        hasMore,
        status: 'idle'
      }
    }
  }
}
