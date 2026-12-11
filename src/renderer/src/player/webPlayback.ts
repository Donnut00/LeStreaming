export function predictWebPlayback(filename: string, mime?: string, canPlay?: (mime: string) => string): string | null {
  const match = filename.match(/\.mkv\b|\bhevc\b|\bx265\b|\bh[.\s-]?265\b|\be[.\s-]?ac[.\s-]?3\b|\bac[.\s-]?3\b|\bdts\b|\btruehd\b|\batmos\b/i)
  if (match) return match[0].replace(/^\./, '').toUpperCase()
  if (mime && canPlay && !canPlay(mime)) return mime
  return null
}
