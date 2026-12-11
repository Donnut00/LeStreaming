import { useEffect } from 'react'
import { create } from 'zustand'
import type { LibraryStatus } from '@shared/types'
import { api } from '../lib/api'

const BATCH_DELAY_MS = 150
const MAX_BATCH_SIZE = 100
const DEFAULT_STATUS: LibraryStatus = { watched: false, watchLater: false, inProgress: false }

interface LibraryStatusStore {
  statuses: Record<string, LibraryStatus>
  retain: (id: string) => () => void
  fetchNow: (ids: string[]) => Promise<Record<string, LibraryStatus>>
  setOptimistic: (id: string, patch: Partial<LibraryStatus>) => () => void
}

const tracked = new Map<string, number>()
const pending = new Set<string>()
const inFlight = new Map<string, Promise<unknown>>()
let batchTimer: ReturnType<typeof setTimeout> | undefined
let unsubscribe: (() => void) | undefined
let version = 0

function fetchChunks(ids: string[]): Promise<Record<string, LibraryStatus>> {
  if (ids.length === 0) return Promise.resolve({})
  const fetchVersion = version
  const unique = [...new Set(ids)]
  const run = (async () => {
    const merged: Record<string, LibraryStatus> = {}
    for (let i = 0; i < unique.length; i += MAX_BATCH_SIZE) {
      const chunk = unique.slice(i, i + MAX_BATCH_SIZE)
      const res = await api().libraryGetStatus(chunk)
      Object.assign(merged, res)
    }
    if (fetchVersion !== version) return {}
    useLibraryStatusStore.setState((state) => ({
      statuses: { ...state.statuses, ...merged }
    }))
    return merged
  })()
  for (const id of unique) inFlight.set(id, run)
  const cleanup = (): void => {
    for (const id of unique) if (inFlight.get(id) === run) inFlight.delete(id)
  }
  return run.then(
    (v) => { cleanup(); return v },
    (e) => { cleanup(); throw e }
  )
}

function scheduleFlush(): void {
  if (batchTimer !== undefined || pending.size === 0) return
  batchTimer = setTimeout(() => {
    batchTimer = undefined
    const batch = [...pending]
    pending.clear()
    void fetchChunks(batch).catch(() => undefined)
  }, BATCH_DELAY_MS)
}

function ensureSubscribed(): void {
  if (unsubscribe || typeof window === 'undefined' || typeof window.api?.on !== 'function') return
  unsubscribe = window.api.on('library:changed', () => {
    version++
    const activeIds = [...tracked.keys()]
    // Drop cached entries for unmounted cards so navigating back fetches fresh data.
    useLibraryStatusStore.setState((state) => {
      const next: Record<string, LibraryStatus> = {}
      for (const id of activeIds) {
        if (state.statuses[id]) next[id] = state.statuses[id]
      }
      return { statuses: next }
    })
    if (activeIds.length > 0) {
      void fetchChunks(activeIds).catch(() => undefined)
    }
  })
}

export const useLibraryStatusStore = create<LibraryStatusStore>((set, get) => ({
  statuses: {},
  retain: (id: string) => {
    ensureSubscribed()
    tracked.set(id, (tracked.get(id) ?? 0) + 1)
    const state = get()
    if (!state.statuses[id] && !inFlight.has(id)) {
      pending.add(id)
      scheduleFlush()
    }
    return () => {
      const count = (tracked.get(id) ?? 1) - 1
      if (count <= 0) tracked.delete(id)
      else tracked.set(id, count)
    }
  },
  fetchNow: async (ids: string[]) => {
    ensureSubscribed()
    const waiting = [...new Set(ids.map((id) => inFlight.get(id)).filter((p): p is Promise<unknown> => Boolean(p)))]
    const missing = ids.filter((id) => !get().statuses[id] && !inFlight.has(id))
    for (const id of missing) pending.delete(id)
    await Promise.all([
      ...waiting.map((p) => p.catch(() => undefined)),
      ...(missing.length > 0 ? [fetchChunks(missing)] : [])
    ])
    // Retry once if library:changed invalidated our in-flight fetch before it wrote to the store.
    const retryWaiting = [...new Set(ids.map((id) => inFlight.get(id)).filter((p): p is Promise<unknown> => Boolean(p)))]
    const retryMissing = ids.filter((id) => !get().statuses[id] && !inFlight.has(id))
    if (retryWaiting.length > 0 || retryMissing.length > 0) {
      await Promise.all([
        ...retryWaiting.map((p) => p.catch(() => undefined)),
        ...(retryMissing.length > 0 ? [fetchChunks(retryMissing).catch(() => undefined)] : [])
      ])
    }
    const current = get().statuses
    return Object.fromEntries(ids.map((id) => [id, current[id] ?? DEFAULT_STATUS]))
  },
  setOptimistic: (id: string, patch: Partial<LibraryStatus>) => {
    const prev = get().statuses[id]
    set((state) => ({
      statuses: {
        ...state.statuses,
        [id]: { ...(state.statuses[id] ?? DEFAULT_STATUS), ...patch }
      }
    }))
    return () => {
      set((state) => {
        const next = { ...state.statuses }
        if (prev) next[id] = prev
        else delete next[id]
        return { statuses: next }
      })
    }
  }
}))

/** Subscribes a mounted card or detail view to batched, alias-aware library status. */
export function useLibraryStatus(id: string | undefined): LibraryStatus | undefined {
  useEffect(() => {
    if (!id) return
    return useLibraryStatusStore.getState().retain(id)
  }, [id])
  return useLibraryStatusStore((s) => (id ? s.statuses[id] : undefined))
}

export function resetLibraryStatusForTests(): void {
  if (batchTimer !== undefined) {
    clearTimeout(batchTimer)
    batchTimer = undefined
  }
  unsubscribe?.()
  unsubscribe = undefined
  tracked.clear()
  pending.clear()
  inFlight.clear()
  version = 0
  useLibraryStatusStore.setState({ statuses: {} })
}
