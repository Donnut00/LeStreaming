/** "23:15" or "1:05:10". */
export function formatClock(totalSec: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(totalSec) ? totalSec : 0))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  const pad = (n: number): string => String(n).padStart(2, '0')
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`
}

/** "3 h 05 min" / "45 min" — for statistics (rounded to the minute). */
export function formatHoursMinutes(totalSec: number): string {
  const mins = Math.max(0, Math.round((Number.isFinite(totalSec) ? totalSec : 0) / 60))
  const h = Math.floor(mins / 60)
  const m = mins % 60
  if (h === 0) return `${m} min`
  return `${h} h ${String(m).padStart(2, '0')} min`
}

/** Runtime in minutes -> "2 h 28 min" / "45 min". */
export function formatRuntime(min: number | undefined): string {
  if (!min || min <= 0) return ''
  return formatHoursMinutes(min * 60)
}

/** Bytes -> "4,2 GB" (Italian decimal comma). */
export function formatSize(bytes: number | undefined): string {
  if (!bytes || bytes <= 0) return ''
  const gb = bytes / 1024 ** 3
  if (gb >= 1) return `${gb.toFixed(1).replace('.', ',')} GB`
  return `${Math.round(bytes / 1024 ** 2)} MB`
}

const MONTHS = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic']

/** ISO date -> "12 mar 2021" (timezone independent). */
export function formatDate(iso: string | undefined): string {
  if (!iso) return ''
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso)
  if (!m) return ''
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1] ?? ''} ${m[1]}`
}

/** Seconds -> whole percent 0..100. */
export function percent(positionSec: number, durationSec: number): number {
  if (!durationSec || durationSec <= 0) return 0
  return Math.min(100, Math.max(0, Math.round((positionSec / durationSec) * 100)))
}

export function plural(n: number, one: string, many: string): string {
  return n === 1 ? one : many
}
