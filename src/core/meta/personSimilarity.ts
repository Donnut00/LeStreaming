/** Minimum similarity score (0..1) required to keep a person match. */
export const PERSON_SIMILARITY_THRESHOLD = 0.75
/** Maximum parallel TMDB /search/person calls per user search query. */
export const MAX_PERSON_SEARCH_QUERIES = 4
/** Maximum matched people returned per search. */
export const MAX_PERSON_MATCHES = 3
/** Maximum deduped credits returned per matched person. */
export const MAX_PERSON_CREDITS = 40
/** Timeout (ms) for TMDB person search and combined_credits requests. */
export const PERSON_SEARCH_TIMEOUT_MS = 8_000

export function normalizePersonName(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function damerauLevenshtein(a: string, b: string): number {
  const m = a.length
  const n = b.length
  if (m === 0) return n
  if (n === 0) return m
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0))
  for (let i = 0; i <= m; i++) dp[i][0] = i
  for (let j = 0; j <= n; j++) dp[0][j] = j
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      let best = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      )
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        best = Math.min(best, dp[i - 2][j - 2] + 1)
      }
      dp[i][j] = best
    }
  }
  return dp[m][n]
}

const stringSimilarity = (a: string, b: string): number => {
  const maxLen = Math.max(a.length, b.length)
  if (maxLen === 0) return 0
  return 1 - damerauLevenshtein(a, b) / maxLen
}

export function personNameSimilarity(query: string, candidate: string): number {
  const nq = normalizePersonName(query)
  const nc = normalizePersonName(candidate)
  if (!nq || !nc) return 0
  if (nq === nc) return 1
  const compactSim = stringSimilarity(nq.replace(/\s+/g, ''), nc.replace(/\s+/g, ''))
  const qTokens = nq.split(' ')
  const cTokens = nc.split(' ')
  const avgBest = (from: string[], to: string[]): number =>
    from.reduce((sum, t) => sum + Math.max(...to.map((u) => stringSimilarity(t, u))), 0) / from.length
  const tokenSim = (avgBest(qTokens, cTokens) + avgBest(cTokens, qTokens)) / 2
  return Math.max(compactSim, tokenSim)
}

export function personQueryVariants(query: string): string[] {
  const trimmed = query.trim()
  if (!trimmed) return []
  const seen = new Set<string>([trimmed])
  const add = (v: string): void => {
    const clean = v.trim()
    if (clean && seen.size < MAX_PERSON_SEARCH_QUERIES) seen.add(clean)
  }
  const tokens = trimmed.split(/\s+/).filter((t) => t.length >= 3)
  for (const token of [...tokens].sort((a, b) => b.length - a.length)) {
    add(token)
  }
  if (tokens.length === 1 && tokens[0].length >= 4 && seen.size < MAX_PERSON_SEARCH_QUERIES) {
    add(tokens[0].slice(0, -1))
    if (tokens[0].length >= 6) add(tokens[0].slice(0, Math.ceil(tokens[0].length / 2)))
  }
  return [...seen].slice(0, MAX_PERSON_SEARCH_QUERIES)
}
