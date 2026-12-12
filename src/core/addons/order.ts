// Keep unspecified entries in their previous order; ignore unknown and repeated IDs.
export function orderByIds<T extends { id: string }>(items: T[], ids: string[]): T[] {
  const remaining = new Map(items.map((item) => [item.id, item]))
  const ordered: T[] = []
  for (const id of ids) {
    const item = remaining.get(id)
    if (item) ordered.push(item)
    remaining.delete(id)
  }
  return [...ordered, ...remaining.values()]
}
