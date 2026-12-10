export function sourceFilters<T extends { addonName: string }>(
  ranked: T[],
  selected: string | null
): { addons: { name: string; count: number }[]; visible: T[]; active: string | null } {
  const counts = new Map<string, number>()
  for (const { addonName } of ranked) counts.set(addonName, (counts.get(addonName) ?? 0) + 1)

  const active = selected !== null && counts.has(selected) ? selected : null
  return {
    addons: Array.from(counts, ([name, count]) => ({ name, count })),
    visible: active === null ? ranked : ranked.filter((source) => source.addonName === active),
    active
  }
}
