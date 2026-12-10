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

/** Checks whether a title is in watch-later under either its route alias (e.g. tmdb:*) or canonical id (tt*). */
export function isInWatchLaterList(
  list: ReadonlyArray<{ id: string }>,
  routeId: string,
  canonicalId?: string
): boolean {
  return list.some((m) => m.id === routeId || (canonicalId !== undefined && m.id === canonicalId))
}

/** Returns every matching watch-later id (alias and/or canonical) so removal cleans up legacy entries too. */
export function watchLaterIdsToRemove(
  list: ReadonlyArray<{ id: string }>,
  routeId: string,
  canonicalId?: string
): string[] {
  const targets = new Set<string>([routeId])
  if (canonicalId) targets.add(canonicalId)
  const found = list.filter((m) => targets.has(m.id)).map((m) => m.id)
  if (found.length > 0) return [...new Set(found)]
  return [canonicalId ?? routeId]
}
