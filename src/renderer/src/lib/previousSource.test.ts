import { beforeEach, describe, expect, it } from 'vitest'
import {
  extractPreviousSourceRef,
  getPreviousSource,
  matchesPreviousSource,
  prioritizePreviousSource,
  savePreviousSource
} from './previousSource'

const store = new Map<string, string>()
beforeEach(() => {
  store.clear()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v)
  }
})

describe('previousSource', () => {
  it('extracts normalized ref, null when empty', () => {
    expect(extractPreviousSourceRef({ publisher: ' MeM ', bingeGroup: ' g ' })).toEqual({ publisher: 'mem', bingeGroup: 'g' })
    expect(extractPreviousSourceRef({ publisher: ' ' })).toBeNull()
  })

  it('saves and reads per series, clears the entry when the stream has no identity', () => {
    savePreviousSource('tt1', { publisher: 'Mem' })
    expect(getPreviousSource('tt1')).toEqual({ publisher: 'mem', bingeGroup: undefined })
    expect(getPreviousSource('tt2')).toBeNull()
    savePreviousSource('tt1', {})
    expect(getPreviousSource('tt1')).toBeNull()
  })

  it('caps stored series at 200, dropping the oldest', () => {
    for (let i = 0; i < 205; i++) savePreviousSource(`s${i}`, { publisher: 'p' })
    expect(Object.keys(JSON.parse(store.get('lestreaming:lastSeriesSource')!))).toHaveLength(200)
  })

  it('does not throw without localStorage', () => {
    ;(globalThis as { localStorage?: unknown }).localStorage = undefined
    expect(() => savePreviousSource('tt1', { publisher: 'p' })).not.toThrow()
    expect(getPreviousSource('tt1')).toBeNull()
  })

  it('matches publisher case-insensitively, no bingeGroup fallback when publisher known', () => {
    const prev = { publisher: 'mem', bingeGroup: 'g' }
    expect(matchesPreviousSource({ publisher: 'MEM' }, prev)).toBe(true)
    expect(matchesPreviousSource({ publisher: 'other', bingeGroup: 'g' }, prev)).toBe(false)
    expect(matchesPreviousSource({}, null)).toBe(false)
  })

  it('falls back to bingeGroup only when publisher is absent', () => {
    expect(matchesPreviousSource({ bingeGroup: 'g' }, { bingeGroup: 'g' })).toBe(true)
    expect(matchesPreviousSource({ bingeGroup: 'x' }, { bingeGroup: 'g' })).toBe(false)
  })

  it('prioritizes matches keeping relative order', () => {
    const list = [{ publisher: 'a' }, { publisher: 'mem' }, { publisher: 'b' }, { publisher: 'MEM' }]
    expect(prioritizePreviousSource(list, { publisher: 'mem' })).toEqual([list[1], list[3], list[0], list[2]])
    expect(prioritizePreviousSource(list, null)).toBe(list)
  })
})
