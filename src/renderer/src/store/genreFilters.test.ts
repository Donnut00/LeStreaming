import { beforeEach, describe, expect, it } from 'vitest'
import { useGenreFilters } from './genreFilters'

describe('genreFilters store', () => {
  beforeEach(() => useGenreFilters.setState({ genres: {}, scroll: {} }))

  it('remembers the genre per row and distinguishes "Tutti" from untouched', () => {
    const { setGenre } = useGenreFilters.getState()
    setGenre('a', 'Action')
    setGenre('b', undefined)
    const { genres } = useGenreFilters.getState()
    expect(genres.a).toBe('Action')
    expect(genres.b).toBeNull()
    expect(genres.c).toBeUndefined()
  })

  it('resets the stored scroll when the genre changes but keeps other rows', () => {
    const s = useGenreFilters.getState()
    s.setScroll('a', 480.4)
    s.setScroll('b', 120)
    s.setGenre('a', 'Comedy')
    const { scroll } = useGenreFilters.getState()
    expect(scroll.a).toBe(0)
    expect(scroll.b).toBe(120)
  })

  it('stores rounded, non-negative scroll offsets', () => {
    useGenreFilters.getState().setScroll('a', 99.6)
    expect(useGenreFilters.getState().scroll.a).toBe(100)
    useGenreFilters.getState().setScroll('a', -5)
    expect(useGenreFilters.getState().scroll.a).toBe(0)
  })
})
