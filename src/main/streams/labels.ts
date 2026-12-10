import type { Settings, StreamCandidate } from '@shared/types'

const languages = [
  ['ita', '🇮🇹', 'ita|italian[oa]?'], ['eng', '🇬🇧🇺🇸🇦🇺🇨🇦', 'eng|english|inglese'],
  ['fra', '🇫🇷', 'fra|fre|french|francese'], ['spa', '🇪🇸🇲🇽', 'spa|esp|spanish|spagnolo'],
  ['deu', '🇩🇪', 'deu|ger|german|tedesco'], ['por', '🇧🇷🇵🇹', 'por|ptbr|portuguese|portoghese'],
  ['jpn', '🇯🇵', 'jpn|japanese|giapponese'], ['kor', '🇰🇷', 'kor|korean|coreano'],
  ['rus', '🇷🇺', 'rus|russian|russo'], ['zho', '🇨🇳🇹🇼', 'zho|chi|chinese|cinese'],
  ['hin', '🇮🇳', 'hin|hindi'], ['ara', '🇸🇦', 'ara|arabic|arabo'], ['mul', '', 'multi(?:[ ._-]audio)?|multilingual|multilingua|dual[ ._-]audio']
] as const

export function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined
}

export const text = (value: unknown): string | undefined => typeof value === 'string' && value.trim() ? value.trim() : undefined

export function httpUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value)) return
  try {
    const url = new URL(value)
    if (!url.username && !url.password) return value
  } catch { /* malformed URL */ }
  return undefined
}

function headers(value: unknown): Record<string, string> | undefined {
  const object = record(value)
  if (!object) return
  return Object.fromEntries(Object.entries(object).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
}

export function parseStream(value: unknown, addonName: string): StreamCandidate | null {
  const stream = record(value)
  const url = httpUrl(stream?.url)
  if (!stream || !url) return null
  const hint = record(stream.behaviorHints)
  const name = text(stream.name)
  const description = text(stream.description) ?? text(stream.title)
  const filename = text(hint?.filename) ?? description?.split('\n')[0].match(/^.+\.(?:mkv|mp4|avi|m4v|webm|mov)$/i)?.[0]
  const label = [name, description, filename].filter(Boolean).join('\n').replace(/_/g, ' ')
  const size = /\b(\d+(?:[.,]\d+)?)\s*(Gi?B|Mi?B)\b/i.exec(label)
  const rawSize = hint?.videoSize
  const videoSize = typeof rawSize === 'number' && Number.isSafeInteger(rawSize) && rawSize > 0 ? rawSize : undefined
  const proxy = record(hint?.proxyHeaders)
  const flags = label.match(/\p{Regional_Indicator}{2}/gu) ?? []
  return {
    addonName, url, title: description ?? filename ?? name ?? addonName, filename,
    sizeBytes: size ? Math.round(Number(size[1].replace(',', '.')) * 1024 ** (/^g/i.test(size[2]) ? 3 : 2)) : videoSize,
    resolution: /\b(?:2160p?|4k|uhd)\b/i.test(label) ? '2160p' : /\b(?:1080[pi]?|full[ .-]?hd)\b/i.test(label) ? '1080p' : /\b720p?\b/i.test(label) ? '720p' : /\b(?:sd|480p|576p)\b/i.test(label) ? 'sd' : '?',
    hdr: /\b(?:dv|dovi|dolby[ .-]?vision)\b/i.test(label) ? 'DV' : /\bhdr10\+/i.test(label) ? 'HDR10+' : /\bhdr(?:10)?\b/i.test(label) ? 'HDR' : null,
    remux: /\b(?:br)?remux\b/i.test(label),
    codec: /\b(?:hevc|[xh][ .-]?265)\b/i.test(label) ? 'HEVC' : /\b(?:avc|[xh][ .-]?264)\b/i.test(label) ? 'AVC' : /\bav1\b/i.test(label) ? 'AV1' : undefined,
    audio: audioFormats.find(([, pattern]) => pattern.test(label))?.[0],
    languages: languages.filter(([, icons, words]) => flags.some((flag) => icons.includes(flag)) || new RegExp(`\\b(?:${words})\\b`, 'i').test(label)).map(([code]) => code),
    cached: !/\[(?:AD|AllDebrid)\s+download\]|\b(?:uncached|not[ .-]+cached)\b/i.test(label) && (typeof hint?.cached === 'boolean' ? hint.cached : /\[AD\+\]|⚡|\bcached\b/i.test(label)),
    videoHash: text(hint?.videoHash), videoSize, bingeGroup: text(hint?.bingeGroup),
    proxyHeaders: proxy ? { request: headers(proxy.request), response: headers(proxy.response) } : undefined
  }
}

const audioFormats: [string, RegExp][] = [
  ['Atmos', /\batmos\b/i], ['TrueHD', /\btrue[ .-]?hd\b/i], ['DTS-HD', /\bdts[ .-]?hd\b/i],
  ['DTS', /\bdts\b/i], ['DD+', /\bddp\d*\b|\bdd\+|\be[ .-]?ac[ .-]?3\b/i], ['AAC', /\baac\d*\b/i]
]
const score = { '2160p': 4, '1080p': 3, '720p': 2, sd: 1, '?': 0 }

export function rankStreams(candidates: StreamCandidate[], settings: Settings): StreamCandidate[] {
  const audioRank = (stream: StreamCandidate): number => {
    const index = settings.preferredAudio.findIndex((lang) => stream.languages.includes(lang))
    return index === -1 ? settings.preferredAudio.length : index
  }
  const seen = new Set<string>()
  return candidates.filter((stream) => score[stream.resolution] <= score[settings.player.maxQuality])
    .sort((a, b) => Number(b.cached) - Number(a.cached) || audioRank(a) - audioRank(b) ||
      (settings.player.hdr ? 0 : Number(!!a.hdr) - Number(!!b.hdr)) || score[b.resolution] - score[a.resolution] ||
      Number(b.remux) - Number(a.remux) || (b.sizeBytes ?? 0) - (a.sizeBytes ?? 0))
    .filter((stream) => {
      if (!stream.filename || !stream.sizeBytes) return true
      const key = `${stream.sizeBytes}:${stream.filename.toLowerCase()}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
}

export function pickNextEpisodeStream(candidates: StreamCandidate[], bingeGroup?: string): StreamCandidate | null {
  return (bingeGroup ? candidates.find((candidate) => candidate.bingeGroup === bingeGroup) : undefined) ?? candidates[0] ?? null
}
