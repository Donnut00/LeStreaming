import { describe, expect, it } from 'vitest'
import { deepMerge } from './deepMerge'

describe('deepMerge', () => {
  it('merges nested objects, replaces arrays', () => {
    const r = deepMerge({ a: { b: 1, c: 2 }, l: [1, 2] }, { a: { c: 3 }, l: [9] })
    expect(r).toEqual({ a: { b: 1, c: 3 }, l: [9] })
  })
  it('ignores undefined', () => {
    expect(deepMerge({ a: 1 }, { a: undefined })).toEqual({ a: 1 })
  })
})
