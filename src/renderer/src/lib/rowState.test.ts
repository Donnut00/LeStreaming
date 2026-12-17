import { describe, expect, it } from 'vitest'
import type { MetaPreview } from '@shared/types'
import { computeNextWindowStep, computeWindowScrollLeft, initialRowState, rowReducer } from './rowState'

const m = (id: string): MetaPreview => ({ id, type: 'movie', name: id })

describe('rowReducer', () => {
  it('appends pages and advances skip', () => {
    let s = rowReducer(initialRowState, { type: 'loadStart' })
    expect(s.status).toBe('loading')
    s = rowReducer(s, { type: 'loadOk', page: { items: [m('a'), m('b')], hasMore: true, nextSkip: 2 } })
    expect(s).toMatchObject({ skip: 2, hasMore: true, status: 'idle' })
    expect(s.items).toHaveLength(2)
  })
  it('dedupes and stops when a page brings nothing new', () => {
    let s = rowReducer(initialRowState, { type: 'loadOk', page: { items: [m('a')], hasMore: true, nextSkip: 1 } })
    s = rowReducer(s, { type: 'loadOk', page: { items: [m('a')], hasMore: true, nextSkip: 2 } })
    expect(s.items).toHaveLength(1)
    expect(s.hasMore).toBe(false)
  })
  it('dedupes repeated ids within the same page', () => {
    const s = rowReducer(initialRowState, { type: 'loadOk', page: { items: [m('a'), m('a'), m('b')], hasMore: true, nextSkip: 3 } })
    expect(s.items.map((i) => i.id)).toEqual(['a', 'b'])
  })
  it('stops on hasMore=false', () => {
    const s = rowReducer(initialRowState, { type: 'loadOk', page: { items: [m('a')], hasMore: false, nextSkip: 1 } })
    expect(s.hasMore).toBe(false)
    expect(rowReducer(s, { type: 'loadStart' })).toBe(s)
  })
  it('does not start twice while loading', () => {
    const s = rowReducer(initialRowState, { type: 'loadStart' })
    expect(rowReducer(s, { type: 'loadStart' })).toBe(s)
  })
  it('error keeps items and can be retried', () => {
    let s = rowReducer(initialRowState, { type: 'loadOk', page: { items: [m('a')], hasMore: true, nextSkip: 1 } })
    s = rowReducer(s, { type: 'loadFail' })
    expect(s.status).toBe('error')
    expect(s.items).toHaveLength(1)
    s = rowReducer(s, { type: 'loadStart' })
    expect(s.status).toBe('loading')
  })
  it('stops paging when nextSkip does not advance instead of fabricating an offset', () => {
    const s = rowReducer(initialRowState, { type: 'loadOk', page: { items: [m('a'), m('b')], hasMore: true, nextSkip: 0 } })
    expect(s.skip).toBe(0)
    expect(s.hasMore).toBe(false)
    expect(s.items).toHaveLength(2)
  })
  it('treats page.failed as error and keeps hasMore for retry', () => {
    let s = rowReducer(initialRowState, { type: 'loadStart' })
    s = rowReducer(s, { type: 'loadOk', page: { items: [], hasMore: false, nextSkip: 0, failed: true } })
    expect(s.status).toBe('error')
    expect(s.hasMore).toBe(true)
    s = rowReducer(s, { type: 'loadStart' })
    expect(s.status).toBe('loading')
  })
})


describe('computeNextWindowStep', () => {
  it('next: slides by WINDOW_STEP and anchors on the first new card', () => {
    expect(computeNextWindowStep(0, 350, 'next')).toEqual({ nextStart: 100, anchorIndex: 200, align: 'start' })
  })
  it('next: partial step when few cards remain', () => {
    expect(computeNextWindowStep(0, 240, 'next')).toEqual({ nextStart: 40, anchorIndex: 200, align: 'start' })
  })
  it('next: null when already at the end', () => {
    expect(computeNextWindowStep(100, 300, 'next')).toBeNull()
  })
  it('prev: slides back and anchors on the last new card', () => {
    expect(computeNextWindowStep(100, 350, 'prev')).toEqual({ nextStart: 0, anchorIndex: 99, align: 'end' })
  })
  it('prev: null at the start', () => {
    expect(computeNextWindowStep(0, 350, 'prev')).toBeNull()
  })
})

describe('computeWindowScrollLeft', () => {
  const base = { clientWidth: 1000, scrollWidth: 5000, scrollerLeft: 100, padLeft: 8, padRight: 8, cardWidth: 160 }
  it('align start leaves the left padding', () => {
    expect(computeWindowScrollLeft({ ...base, scrollLeft: 1000, cardLeft: 600, align: 'start' })).toBe(1492)
  })
  it('align end puts the card at the right edge with padding', () => {
    expect(computeWindowScrollLeft({ ...base, scrollLeft: 1000, cardLeft: 600, align: 'end' })).toBe(668)
  })
  it('clamps to 0 and to scrollWidth - clientWidth', () => {
    expect(computeWindowScrollLeft({ ...base, scrollLeft: 0, cardLeft: 100, align: 'start' })).toBe(0)
    expect(computeWindowScrollLeft({ ...base, scrollLeft: 4000, cardLeft: 900, align: 'start' })).toBe(4000)
  })
})
