/** "15GB,4GB" -> { movie: '15', series: '4' } */
export function parseSize(s: string | undefined): { movie: string; series: string } {
  if (!s) return { movie: '', series: '' }
  const parts = s.split(',').map((p) => p.replace(/gb/i, '').trim())
  return { movie: parts[0] ?? '', series: parts[parts.length - 1] ?? '' }
}

function parsePositiveGb(raw: string): number | null {
  const normalized = raw.trim().replace(',', '.')
  if (!normalized) return null
  if (!/^\d+(?:\.\d+)?$/.test(normalized)) return Number.NaN
  const n = Number(normalized)
  return Number.isFinite(n) && n > 0 ? n : Number.NaN
}

export type SizeValidation =
  | { ok: true; value: string | undefined }
  | { ok: false; error: string }

/** Validates movie/series GB inputs (supports comma or dot decimals) and builds Torrentio sizefilter. */
export function validateAndBuildSize(movie: string, series: string): SizeValidation {
  const m = parsePositiveGb(movie)
  const s = parsePositiveGb(series)
  if (Number.isNaN(m) || Number.isNaN(s)) {
    return { ok: false, error: 'Inserisci un numero positivo in GB (es. 15 oppure 4,5), oppure lascia vuoto.' }
  }
  if (m === null && s === null) return { ok: true, value: undefined }
  const mv = m ?? s!
  const sv = s ?? m!
  return { ok: true, value: `${mv}GB,${sv}GB` }
}

/** Parses max-results-per-quality input: empty or 0 means no limit (undefined). */
export function parseLimitInput(raw: string): number | undefined {
  const trimmed = raw.trim()
  if (!trimmed) return undefined
  const n = Math.floor(Number(trimmed))
  if (!Number.isFinite(n) || n <= 0) return undefined
  return n
}
