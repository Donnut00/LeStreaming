import { describe, expect, it } from 'vitest'
import type { MetaPreview } from '@shared/types'
import { initialRowState, rowReducer } from './rowState'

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
