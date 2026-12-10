import { describe, expect, it, vi } from 'vitest'
import { createDebouncer, createSerialQueue, withTimeout } from './async'

describe('withTimeout', () => {
  it('returns the value when fast, undefined when slow, and never rejects', async () => {
    expect(await withTimeout(Promise.resolve(7), 50)).toBe(7)
    expect(await withTimeout(new Promise<number>((r) => setTimeout(() => r(1), 200)), 20)).toBeUndefined()
    expect(await withTimeout(Promise.reject(new Error('x')), 50)).toBeUndefined()
  })
})

describe('createSerialQueue', () => {
  it('runs tasks in order even when an earlier one fails', async () => {
    const serial = createSerialQueue()
    const order: string[] = []
    const a = serial(async () => {
      await new Promise((r) => setTimeout(r, 30))
      order.push('a')
      throw new Error('boom')
    })
    const b = serial(async () => {
      order.push('b')
      return 2
    })
    await expect(a).rejects.toThrow('boom')
    expect(await b).toBe(2)
    expect(order).toEqual(['a', 'b'])
  })
})

describe('createDebouncer', () => {
  it('coalesces writes and flushes on demand', () => {
    vi.useFakeTimers()
    const fn = vi.fn()
    const d = createDebouncer(fn, 400)
    d.schedule()
    vi.advanceTimersByTime(300)
    d.schedule()
    vi.advanceTimersByTime(300)
    expect(fn).not.toHaveBeenCalled()
    vi.advanceTimersByTime(100)
    expect(fn).toHaveBeenCalledTimes(1)
    d.schedule()
    d.flush()
    expect(fn).toHaveBeenCalledTimes(2)
    d.flush()
    expect(fn).toHaveBeenCalledTimes(2)
    vi.useRealTimers()
  })
})
