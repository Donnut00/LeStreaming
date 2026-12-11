import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LibraryStatus } from '@shared/types'
import { resetLibraryStatusForTests, useLibraryStatusStore } from './libraryStatus'

const status = (overrides: Partial<LibraryStatus> = {}): LibraryStatus => ({
  watched: false,
  watchLater: false,
  inProgress: false,
  ...overrides
})

describe('libraryStatus store', () => {
  const originalWindow = globalThis.window
  let libraryChangedCb: (() => void) | undefined
  let libraryGetStatusMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    vi.useFakeTimers()
    libraryChangedCb = undefined
    libraryGetStatusMock = vi.fn(async (ids: string[]) =>
      Object.fromEntries(ids.map((id) => [id, status({ watched: id === 'tt1' })]))
    )
    ;(globalThis as { window?: unknown }).window = {
      api: {
        libraryGetStatus: libraryGetStatusMock,
        on: vi.fn((event: string, cb: () => void) => {
          if (event === 'library:changed') libraryChangedCb = cb
          return () => {
            if (libraryChangedCb === cb) libraryChangedCb = undefined
          }
        })
      }
    }
    resetLibraryStatusForTests()
  })

  afterEach(() => {
    vi.useRealTimers()
    ;(globalThis as { window?: unknown }).window = originalWindow
  })

  it('batches requested ids after ~150ms debounce and caps each call at 100 ids', async () => {
    const store = useLibraryStatusStore.getState()
    const ids = Array.from({ length: 105 }, (_, i) => `tt${i}`)
    for (const id of ids) store.retain(id)

    expect(libraryGetStatusMock).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(160)

    expect(libraryGetStatusMock).toHaveBeenCalledTimes(2)
    expect(libraryGetStatusMock.mock.calls[0][0]).toHaveLength(100)
    expect(libraryGetStatusMock.mock.calls[1][0]).toHaveLength(5)
    expect(useLibraryStatusStore.getState().statuses.tt1).toEqual(status({ watched: true }))
  })

  it('caches resolved ids and skips duplicate requests', async () => {
    const store = useLibraryStatusStore.getState()
    store.retain('tt1')
    store.retain('tt1')
    await vi.advanceTimersByTimeAsync(160)
    expect(libraryGetStatusMock).toHaveBeenCalledTimes(1)
    expect(libraryGetStatusMock).toHaveBeenCalledWith(['tt1'])

    store.retain('tt1')
    await vi.advanceTimersByTimeAsync(160)
    expect(libraryGetStatusMock).toHaveBeenCalledTimes(1)
  })

  it('refetches mounted ids when library:changed is emitted', async () => {
    const store = useLibraryStatusStore.getState()
    store.retain('tt1')
    store.retain('tt2')
    await vi.advanceTimersByTimeAsync(160)
    expect(libraryGetStatusMock).toHaveBeenCalledTimes(1)

    libraryGetStatusMock.mockResolvedValueOnce({
      tt1: status({ watched: true, watchLater: true }),
      tt2: status({ watched: true })
    })
    libraryChangedCb?.()
    await vi.advanceTimersByTimeAsync(10)

    expect(libraryGetStatusMock).toHaveBeenCalledTimes(2)
    expect(useLibraryStatusStore.getState().statuses.tt2).toEqual(status({ watched: true }))
  })

  it('applies optimistic updates immediately and supports rollback', () => {
    const store = useLibraryStatusStore.getState()
    const rollback = store.setOptimistic('tt9', { watched: true })
    expect(useLibraryStatusStore.getState().statuses.tt9).toEqual(status({ watched: true }))
    rollback()
    expect(useLibraryStatusStore.getState().statuses.tt9).toBeUndefined()
  })
})
