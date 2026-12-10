import { useCallback, useEffect, useRef, useState } from 'react'
import type { LeEventName } from '@shared/ipc'
import { errorMessage } from '../lib/api'

export interface AsyncState<T> {
  data: T | undefined
  loading: boolean
  error: string | null
  reload: () => void
}

/**
 * Runs `fn` on mount / when deps change, and again when any of `events` fires.
 * Stale responses are ignored; previous data stays visible while reloading.
 */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[], events: LeEventName[] = []): AsyncState<T> {
  const [data, setData] = useState<T | undefined>(undefined)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [tick, setTick] = useState(0)
  const fnRef = useRef(fn)
  fnRef.current = fn
  const eventsKey = events.join(',')

  useEffect(() => {
    let alive = true
    setLoading(true)
    fnRef
      .current()
      .then((d) => {
        if (!alive) return
        setData(d)
        setError(null)
      })
      .catch((e) => {
        if (alive) setError(errorMessage(e))
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick])

  useEffect(() => {
    if (!eventsKey) return
    const offs = (eventsKey.split(',') as LeEventName[]).map((ev) =>
      window.api.on(ev, () => setTick((t) => t + 1))
    )
    return () => offs.forEach((off) => off())
  }, [eventsKey])

  const reload = useCallback(() => setTick((t) => t + 1), [])
  return { data, loading, error, reload }
}
