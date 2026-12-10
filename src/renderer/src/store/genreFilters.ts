import { create } from 'zustand'

/**
 * Per-row view state kept in memory for the whole session, so that leaving Home (or a
 * 'library:changed' refresh) does not reset the genre the user picked or how far a row was scrolled.
 */
interface GenreFilterStore {
  /** rowKey -> chosen genre; `null` = "Tutti" was chosen explicitly; missing = never touched. */
  genres: Record<string, string | null>
  /** rowKey -> horizontal scroll offset in px. */
  scroll: Record<string, number>
  setGenre: (rowKey: string, genre: string | undefined) => void
  setScroll: (rowKey: string, left: number) => void
}

export const useGenreFilters = create<GenreFilterStore>((set) => ({
  genres: {},
  scroll: {},
  setGenre: (rowKey, genre) =>
    set((s) => ({
      genres: { ...s.genres, [rowKey]: genre ?? null },
      // A different genre is a different list: forget the old scroll offset.
      scroll: { ...s.scroll, [rowKey]: 0 }
    })),
  setScroll: (rowKey, left) =>
    set((s) => (s.scroll[rowKey] === left ? s : { scroll: { ...s.scroll, [rowKey]: Math.max(0, Math.round(left)) } }))
}))
