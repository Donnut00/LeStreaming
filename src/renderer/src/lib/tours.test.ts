import { describe, expect, it } from 'vitest'
import { TOURS, tourForPath } from './tours'

describe('tours', () => {
  it('maps paths', () => {
    expect(tourForPath('/')).toBe('home')
    expect(tourForPath('/detail/movie/tt1')).toBe('detail')
    expect(tourForPath('/settings/debrid')).toBe('settings')
    expect(tourForPath('/search')).toBeNull()
  })
  it('every mapped tour has steps', () => {
    for (const id of ['home', 'detail', 'library', 'settings']) expect(TOURS[id].length).toBeGreaterThan(0)
  })
})
