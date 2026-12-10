export function moveIndex<T>(list: readonly T[], from: number, to: number): T[] {
  if (from === to || from < 0 || from >= list.length) return [...list]
  const clamped = Math.max(0, Math.min(list.length - 1, to))
  const next = [...list]
  const [item] = next.splice(from, 1)
  next.splice(clamped, 0, item)
  return next
}

/** Move the element with `id` one step up/down. Returns the same order if not possible. */
export function moveById<T extends { id: string }>(list: readonly T[], id: string, dir: 'up' | 'down'): T[] {
  const i = list.findIndex((x) => x.id === id)
  if (i < 0) return [...list]
  return moveIndex(list, i, dir === 'up' ? i - 1 : i + 1)
}
