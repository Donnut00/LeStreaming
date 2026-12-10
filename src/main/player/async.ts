/** Resolve with the promise result, or `undefined` if it takes longer than `ms` (never rejects). */
export async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), ms)
  })
  try {
    return await Promise.race([promise.catch(() => undefined), timeout])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/** Runs tasks strictly one after another; a failing task does not block the next. */
export function createSerialQueue(): <T>(task: () => Promise<T>) => Promise<T> {
  let chain: Promise<unknown> = Promise.resolve()
  return <T>(task: () => Promise<T>): Promise<T> => {
    const run = chain.then(task, task)
    chain = run.catch(() => undefined)
    return run
  }
}

/**
 * Trailing-edge debouncer with explicit flush, used for disk writes.
 * `flush()` runs the pending call immediately (if any).
 */
export function createDebouncer(
  fn: () => void,
  ms: number
): { schedule: () => void; flush: () => void; cancel: () => void } {
  let timer: ReturnType<typeof setTimeout> | null = null
  return {
    schedule: () => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => {
        timer = null
        fn()
      }, ms)
    },
    flush: () => {
      if (!timer) return
      clearTimeout(timer)
      timer = null
      fn()
    },
    cancel: () => {
      if (timer) clearTimeout(timer)
      timer = null
    }
  }
}
