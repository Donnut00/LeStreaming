import type { LeApi } from '@shared/ipc'
import type { SubtitleCandidate } from '@shared/types'
import { asSafeFetch, sanitizeAddonHeaders } from '../http/safeFetch'
import type { AddonClientService, AddonRegistryService, MetaService, SettingsReader } from '../services'
import { resolveVideoId } from '../streams/find'
import { httpUrl, record, text } from '../streams/labels'
import { computeOsHash } from './oshash'

// ISO 639-1 and bibliographic aliases used by subtitle addons.
const variants = new Map('it:ita en:eng fr:fra fre:fra es:spa de:deu ger:deu pt:por ja:jpn ko:kor ru:rus zh:zho chi:zho ar:ara cs:ces cze:ces da:dan nl:nld dut:nld el:ell gre:ell fi:fin he:heb hi:hin hu:hun id:ind is:isl ice:isl no:nor pl:pol ro:ron rum:ron sk:slk slo:slk sv:swe tr:tur uk:ukr vi:vie bg:bul hr:hrv sr:srp sl:slv et:est lv:lav lt:lit fa:fas per:fas ms:msa may:msa th:tha ta:tam te:tel bn:ben ca:cat eu:eus baq:eus gl:glg sq:sqi alb:sqi mk:mkd mac:mkd hy:hye arm:hye ka:kat geo:kat af:afr be:bel bs:bos eo:epo kk:kaz ur:urd'.split(' ').map((part) => part.split(':') as [string, string]))
const italianNames = new Intl.DisplayNames('it', { type: 'language', fallback: 'none' })
export function normalizeSubtitleLanguage(raw: string): string {
  const base = raw.trim().toLowerCase().split(/[-_]/)[0]
  return variants.get(base) ?? (/^[a-z]{3}$/.test(base) ? base : 'und')
}

const stripExt = (name: string): string => name.replace(/\.(?:mkv|mp4|avi|srt|vtt|ass|ssa|sub)$/i, '')
const releaseGroup = (name: string): string | undefined => /[.-]([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase()
export function subtitleScore(item: SubtitleCandidate, filename?: string): number {
  if (item.isHashMatch) return 3
  if (!item.filename || !filename) return 0
  const left = stripExt(item.filename).toLowerCase()
  const right = stripExt(filename).toLowerCase()
  if (left === right) return 2
  const group = releaseGroup(left)
  return group && releaseGroup(right) === group ? 1 : 0
}

export function createSubtitlesFinder(deps: {
  registry: AddonRegistryService; client: AddonClientService; meta: MetaService; settings: SettingsReader; fetcher?: typeof fetch
}): LeApi['subtitlesFind'] {
  return async (params) => {
    const safeHeaders = sanitizeAddonHeaders(params.streamHeaders)
    const [id, hints] = await Promise.all([
      resolveVideoId(deps.meta, params.type, params.videoId),
      !params.videoHash && params.streamUrl ? computeOsHash(params.streamUrl, deps.fetcher, safeHeaders).catch(() => undefined) : undefined
    ])
    const hash = params.videoHash ?? hints?.videoHash
    const size = params.videoSize ?? hints?.videoSize
    const extra: Record<string, string | number> = {}
    if (hash) extra.videoHash = hash
    if (size) extra.videoSize = size
    if (params.filename) extra.filename = params.filename
    const addons = await deps.registry.listFor('subtitles', params.type, id)
    const lists = await Promise.all(addons.map(async (addon) => {
      const result = await deps.client.fetchResource<{ subtitles?: unknown[] }>(addon, 'subtitles', params.type, id, Object.keys(extra).length ? extra : undefined, 8_000).catch(() => null)
      return (Array.isArray(result?.subtitles) ? result.subtitles : []).flatMap((raw): SubtitleCandidate[] => {
        const sub = record(raw)
        const url = httpUrl(sub?.url)
        const id = text(sub?.id)
        if (!sub || !url || !id) return []
        const lang = normalizeSubtitleLanguage(text(sub.lang) ?? '')
        const name = lang === 'und' ? 'Lingua sconosciuta' : italianNames.of(lang) ?? lang
        return [{ id, url, lang, label: name.charAt(0).toUpperCase() + name.slice(1), addonName: addon.manifest.name,
          isHashMatch: !!hash && (sub.isHashMatch === true || sub.m === 'h' || text(sub.videoHash)?.toLowerCase() === hash.toLowerCase()),
          filename: text(sub.filename) ?? text(sub.subtitleFileName) ?? text(sub.movieReleaseName) }]
      })
    }))
    const preferred = deps.settings.get().preferredSubs.map(normalizeSubtitleLanguage)
    const priority = (lang: string): number => preferred.includes(lang) ? preferred.indexOf(lang) : preferred.length
    return lists.flat().sort((a, b) => priority(a.lang) - priority(b.lang) || subtitleScore(b, params.filename) - subtitleScore(a, params.filename))
  }
}

const MAX_SUBTITLE_BYTES = 2 * 1024 * 1024
const ALLOWED_SUBTITLE_TYPES = new Set([
  'text/plain',
  'text/vtt',
  'text/srt',
  'text/x-srt',
  'application/x-subrip',
  'application/srt'
])
const SUBTITLE_HTML_RE = /^\s*(?:<!doctype\s+html|<html\b)/i

export function createSubtitlesTextFetcher(deps: { fetcher?: typeof fetch; allowPrivate?: boolean } = {}): LeApi['subtitlesFetchText'] {
  const safe = asSafeFetch(deps.fetcher, deps.allowPrivate ?? true)
  return async (url: string) => {
    if (typeof url !== 'string' || !url.trim()) throw new Error('URL sottotitoli non valido')
    const response = await safe(url, { signal: AbortSignal.timeout(15_000) })
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined)
      throw new Error('Impossibile scaricare i sottotitoli')
    }
    const mime = (response.headers.get('content-type') ?? '').split(';', 1)[0].trim().toLowerCase()
    if (!ALLOWED_SUBTITLE_TYPES.has(mime)) {
      await response.body?.cancel().catch(() => undefined)
      throw new Error('Formato sottotitoli non valido')
    }
    const declaredLength = Number(response.headers.get('content-length'))
    if (Number.isSafeInteger(declaredLength) && declaredLength > MAX_SUBTITLE_BYTES) {
      await response.body?.cancel().catch(() => undefined)
      throw new Error('File sottotitoli troppo grande')
    }
    const reader = response.body?.getReader()
    if (!reader) return ''
    const chunks: Uint8Array[] = []
    let total = 0
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        total += value.byteLength
        if (total > MAX_SUBTITLE_BYTES) throw new Error('File sottotitoli troppo grande')
        chunks.push(value)
      }
    } catch (error) {
      await reader.cancel().catch(() => undefined)
      throw error
    }
    const bytes = new Uint8Array(total)
    let offset = 0
    for (const chunk of chunks) {
      bytes.set(chunk, offset)
      offset += chunk.byteLength
    }
    if (bytes.includes(0)) throw new Error('Formato sottotitoli non valido')
    const body = new TextDecoder('utf-8').decode(bytes)
    if (SUBTITLE_HTML_RE.test(body)) throw new Error('Formato sottotitoli non valido')
    return body
  }
}
