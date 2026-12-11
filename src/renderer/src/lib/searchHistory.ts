export const SEARCH_HISTORY_MAX = 5
export const SEARCH_HISTORY_MIN_LENGTH = 2
export const SEARCH_HISTORY_STORAGE_KEY = 'lestreaming.searchHistory.v1'

export function normalizeSearchQuery(query: string): string {
  return query.trim().replace(/\s+/g, ' ')
}

function searchKey(query: string): string {
  return normalizeSearchQuery(query)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

export function addSearch(list: readonly string[], query: string): string[] {
  const normalized = normalizeSearchQuery(query)
  if (normalized.length < SEARCH_HISTORY_MIN_LENGTH) return [...list]
  const key = searchKey(normalized)
  return [normalized, ...list.filter((item) => searchKey(item) !== key)].slice(0, SEARCH_HISTORY_MAX)
}

export function removeSearch(list: readonly string[], query: string): string[] {
  const key = searchKey(query)
  if (!key) return [...list]
  return list.filter((item) => searchKey(item) !== key)
}

export function parseSearchHistory(raw: string | null | undefined): string[] {
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    const seen = new Set<string>()
    const result: string[] = []
    for (const entry of parsed) {
      if (typeof entry !== 'string') continue
      const normalized = normalizeSearchQuery(entry)
      if (normalized.length < SEARCH_HISTORY_MIN_LENGTH) continue
      const key = searchKey(normalized)
      if (seen.has(key)) continue
      seen.add(key)
      result.push(normalized)
      if (result.length >= SEARCH_HISTORY_MAX) break
    }
    return result
  } catch {
    return []
  }
}
