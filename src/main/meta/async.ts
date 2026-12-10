// Coalesces concurrent requests; failed requests can be retried immediately.
export function timedLru<K, V>(max = 256, ttlMs = 30 * 60_000): (key: K, load: () => Promise<V>) => Promise<V> {
  const entries = new Map<K, { value: Promise<V>; expires: number }>()
  return (key, load) => {
    const prior = entries.get(key)
    entries.delete(key)
    if (prior && prior.expires > Date.now()) {
      entries.set(key, prior)
      return prior.value
    }
    const value = Promise.resolve().then(load)
    entries.set(key, { value, expires: Date.now() + ttlMs })
    if (entries.size > max) entries.delete(entries.keys().next().value!)
    void value.catch(() => {
      if (entries.get(key)?.value === value) entries.delete(key)
    })
    return value
  }
}

export async function mapLimited<T, V>(items: T[], map: (item: T) => Promise<V>, limit = 6): Promise<V[]> {
  const result = new Array<V>(items.length)
  let next = 0
  await Promise.all(Array.from({ length: Math.min(items.length, limit) }, async () => {
    while (next < items.length) {
      const index = next++
      result[index] = await map(items[index])
    }
  }))
  return result
}
