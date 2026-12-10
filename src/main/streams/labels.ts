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

const errorText = /\binvalid\b.*\b(?:api[ _-]?key|apikey|token)\b|\b(?:api[ _-]?key|apikey|token)\b.*\b(?:invalid|wrong|expired)\b|\baccess[ _-]?denied\b|\bexpired\b|\bunauthori[sz]ed\b|\bnot[ _-]premium\b|\bsubscription\b.*\b(?:required|ended)\b/i
// Provider error clips (e.g. Torrentio "failed_access_v2.mp4"); an ordinary /videos/Movie.mp4 is a real file.
const errorUrl = /\/(?:static\/)?videos\/(?:failed|download|error|expired|denied|unauthori[sz]ed|blocked|limit|exceeded|not[_-]?(?:found|premium)|no[_-]?(?:match|stream|file)|access|premium|rar)[\w.-]*\.mp4$/i
// "Italian"/"English" count as audio tags only as release tags (ITALIAN, iTALiAN, italian), never as a Capitalised title word.
const isTitleWord = (word: string): boolean => word.length > 3 && /^[A-Z][a-z]+$/.test(word)
// Audio languages come from the label without subtitle segments ("Sub (Rus Eng)", "Subs: ...").
const audioLabel = (label: string): string => label.replace(/\bsubs?(?:titles?)?\b.*$/gim, '')
function detectLanguages(label: string): string[] {
  const audio = audioLabel(label)
  const flags = audio.match(/\p{Regional_Indicator}{2}/gu) ?? []
  return languages.filter(([, icons, words]) => flags.some((flag) => icons.includes(flag)) ||
    [...audio.matchAll(new RegExp(`\\b(?:${words})\\b`, 'gi'))].some((match) => !isTitleWord(match[0]))).map(([code]) => code)
}

export function parseStream(value: unknown, addonName: string): StreamCandidate | null {
  const stream = record(value)
  const url = httpUrl(stream?.url)
  if (!stream || !url || errorUrl.test(new URL(url).pathname)) return null
  const hint = record(stream.behaviorHints)
  const name = text(stream.name)
  const description = text(stream.description) ?? text(stream.title)
  const filename = text(hint?.filename) ?? description?.split('\n')[0].match(/^.+\.(?:mkv|mp4|avi|m4v|webm|mov)$/i)?.[0]
  if (errorText.test([name, description].filter(Boolean).join('\n'))) return null
  const label = [name, description, filename].filter(Boolean).join('\n').replace(/_/g, ' ')
  const size = /\b(\d+(?:[.,]\d+)?)\s*(Gi?B|Mi?B)\b/i.exec(label)
  const rawSize = hint?.videoSize
  const videoSize = typeof rawSize === 'number' && Number.isSafeInteger(rawSize) && rawSize > 0 ? rawSize : undefined
  const proxy = record(hint?.proxyHeaders)
  return {
    addonName, url, title: description ?? filename ?? name ?? addonName, filename,
    sizeBytes: size ? Math.round(Number(size[1].replace(',', '.')) * 1024 ** (/^g/i.test(size[2]) ? 3 : 2)) : videoSize,
    resolution: /\b(?:2160p?|4k|uhd)\b/i.test(label) ? '2160p' : /\b(?:1080[pi]?|full[ .-]?hd)\b/i.test(label) ? '1080p' : /\b720p?\b/i.test(label) ? '720p' : /\b(?:sd|480p|576p)\b/i.test(label) ? 'sd' : '?',
    hdr: /\b(?:dv|dovi|dolby[ .-]?vision)\b/i.test(label) ? 'DV' : /\bhdr10\+/i.test(label) ? 'HDR10+' : /\bhdr(?:10)?\b/i.test(label) ? 'HDR' : null,
    remux: /\b(?:br)?remux\b/i.test(label),
    codec: /\b(?:hevc|[xh][ .-]?265)\b/i.test(label) ? 'HEVC' : /\b(?:avc|[xh][ .-]?264)\b/i.test(label) ? 'AVC' : /\bav1\b/i.test(label) ? 'AV1' : undefined,
    audio: audioFormats.find(([, pattern]) => pattern.test(label))?.[0],
    languages: detectLanguages(label),
    // An explicit provider flag wins; otherwise "download" only counts as a status badge (name), never inside a file name/description.
    cached: typeof hint?.cached === 'boolean' ? hint.cached : !/⏳|⬇️|\b(?:uncached|not[ .-]+cached)\b/i.test(label) && !/\bdownload\b/i.test(name ?? '') && /\bAD\+|⚡|✅|\bcached\b/i.test(label),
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
    if (index !== -1) return index
    // Multi-audio and untagged releases (most English ones) come right after the preferred languages.
    return stream.languages.length === 0 || stream.languages.includes('mul') ? settings.preferredAudio.length : settings.preferredAudio.length + 1
  }
  const seen = new Set<string>()
  // maxQuality is a preference: when nothing fits under the cap, keep the lowest tier above it.
  const within = candidates.filter((stream) => score[stream.resolution] <= score[settings.player.maxQuality])
  const lowestAbove = Math.min(...candidates.map((stream) => score[stream.resolution]))
  return (within.length ? within : candidates.filter((stream) => score[stream.resolution] === lowestAbove))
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
