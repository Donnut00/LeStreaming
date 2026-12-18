import path from 'node:path'

const videoExtensions = new Set(['.mkv', '.mp4', '.avi', '.webm', '.mov', '.m4v', '.ts', '.m2ts', '.mpg', '.mpeg', '.wmv', '.flv', '.vob', '.ogv', '.3gp'])

export function isVideoFilename(filename: string): boolean {
  return videoExtensions.has(path.extname(filename).toLowerCase())
}

export function titleFromFilename(filename: string): string {
  return (isVideoFilename(filename) ? filename.slice(0, -path.extname(filename).length) : filename).trim() || filename
}

export function parseContentDispositionFilename(header: string | null): string | null {
  if (!header) return null
  const encoded = /(?:^|;)\s*filename\*\s*=\s*UTF-8''([^;]*)/i.exec(header)
  if (encoded) {
    try { return decodeURIComponent(encoded[1].trim().replace(/^"|"$/g, '')) } catch { /* use filename fallback */ }
  }
  const plain = /(?:^|;)\s*filename\s*=\s*(?:"((?:\\.|[^"])*)"|([^;]*))/i.exec(header)
  return plain ? (plain[1]?.replace(/\\(.)/g, '$1') ?? plain[2].trim()) || null : null
}

export function sanitizeFilename(raw: string, fallbackExt = '.mkv', maxLen = 160): string {
  // Control bytes are illegal in Windows filenames.
  // eslint-disable-next-line no-control-regex
  let name = (raw.split(/[\\/]/).pop() ?? '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '').replace(/\s+/g, ' ').replace(/[. ]+$/g, '').trim()
  let ext = path.extname(name)
  if (!videoExtensions.has(ext.toLowerCase())) {
    ext = /^\.[a-z\d]{1,10}$/i.test(fallbackExt) ? fallbackExt : '.mkv'
    name += ext
  }
  let base = name.slice(0, -ext.length).replace(/[. ]+$/g, '') || 'video'
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(base)) base = '_' + base
  return base.slice(0, maxLen - ext.length).replace(/[. ]+$/g, '') + ext
}

export function buildDownloadFilename(opts: { title: string; episodeLabel?: string; streamFilename?: string; contentDisposition?: string | null; finalUrl?: string; contentType?: string | null }): string {
  const disposition = parseContentDispositionFilename(opts.contentDisposition ?? null)
  let urlName = ''
  try { urlName = decodeURIComponent(new URL(opts.finalUrl ?? '').pathname.split('/').pop() ?? '') } catch { /* no URL filename */ }
  const names = [opts.streamFilename, disposition, urlName]
  const ext = names.map((name) => path.extname(name ?? '').toLowerCase()).find((value) => videoExtensions.has(value))
    ?? ({ 'video/mp4': '.mp4', 'video/x-matroska': '.mkv', 'video/webm': '.webm', 'video/quicktime': '.mov', 'video/x-msvideo': '.avi', 'video/mp2t': '.ts' } as Record<string, string>)[opts.contentType?.split(';')[0].trim().toLowerCase() ?? ''] ?? '.mkv'
  const preferred = [opts.streamFilename, disposition].find((name) => name && !/^(video|stream|download)(\.[^.]+)?$/i.test(name.split(/[\\/]/).pop() ?? ''))
  if (preferred) {
    const name = preferred.split(/[\\/]/).pop() ?? ''
    const existing = path.extname(name)
    return sanitizeFilename(videoExtensions.has(existing.toLowerCase()) ? name : name + ext, ext)
  }
  return sanitizeFilename(`${opts.title}${opts.episodeLabel ? ' - ' + opts.episodeLabel : ''}${ext}`, ext)
}

export function ensureUniquePath(dir: string, filename: string, exists: (p: string) => boolean): string {
  const resolvedDir = path.resolve(dir)
  // Keep the full path under Windows MAX_PATH (260), leaving room for " (n)" and ".part".
  const maxLen = Math.max(16, Math.min(160, 240 - resolvedDir.length - 16))
  const rel = path.relative(resolvedDir, path.resolve(resolvedDir, filename))
  if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) throw new Error('Percorso download non valido')
  const ext = path.extname(filename)
  const base = path.basename(filename, ext).slice(0, Math.max(1, maxLen - ext.length))
  let candidate = path.join(resolvedDir, base + ext)
  let n = 2
  while (exists(candidate) || exists(candidate + '.part')) candidate = path.join(resolvedDir, `${base} (${n++})${ext}`)
  return candidate
}
