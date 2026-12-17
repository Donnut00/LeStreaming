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
const audioLabel = (label: string): string => label.replace(/\bmulti[ .-]?sub(?:s|titles)?\b/gi, 'sub').replace(subAfter, '').replace(subBefore, '').replace(/\bsubs?(?:titles?)?\b.*$/gim, '')
function detectLanguages(label: string): string[] {
  const audio = audioLabel(label)
  const flags = audio.match(/\p{Regional_Indicator}{2}/gu) ?? []
  return languages.filter(([, icons, words]) => flags.some((flag) => icons.includes(flag)) ||
    [...audio.matchAll(new RegExp(`\\b(?:${words})\\b`, 'gi'))].some((match) => !isTitleWord(match[0]))).map(([code]) => code)
}

const technicalGroup = /^(?:dlrip|webdlrip|dl|rip|ray|264|265|bit|hd|ma|atmos|ac3|eac3|ddp|aac|dts|flac|opus|truehd|hdr|hdr10|dv|dovi|sub(?:s|titles?)?|ita|eng|multi|dual|audio|remux|proper|repack|extended|uncut|\d+p|4k|uhd|[xh]26[45]|hevc|avc|av1|webrip|webdl|web|bd|bluray|hdtv|dvdrip|cam|ts|nogrp|\d+|10bit|dual[ ._-]audio|sub[ ._-].+)$/i
export const normalizePublisher = (value?: string): string | undefined => value?.trim().toLowerCase() || undefined

export function extractPublisher(filename?: string, title?: string): string | undefined {
  const line = title?.split('\n').map((part) => part.trim()).find((part) => part && !/^[👤💾⚙📁📦🔊💬]/u.test(part))
  for (const input of [filename, line]) {
    if (!input) continue
    const name = input.trim().replace(/\.(?:mkv|mp4|avi|ts|m4v|webm|mov)$/i, '')
    const stripped = name.replace(/(?:\s*(?:\[[^\]]+\]|\([^)]*\)))+\s*$/, '')
    const suffix = /-([A-Za-z0-9][A-Za-z0-9_]{1,29})(?:\.[a-z]{2,3})?$/i.exec(stripped)?.[1]
    if (suffix && !technicalGroup.test(suffix)) return suffix
    const prefix = /^\[([^\]]{2,30})\]/.exec(name)?.[1]
    if (prefix && !technicalGroup.test(prefix)) return prefix
    const brackets = [...name.matchAll(/\[([^\]]{2,30})\]/g)]
    const last = brackets.at(-1)
    if (last && last.index! + last[0].length === name.length && !technicalGroup.test(last[1]) && !/^[a-f\d]{8}$/i.test(last[1])) return last[1]
  }
  return undefined
}

const subLanguages: [string, string][] = [
  ['ITA', 'ita|italian[oa]?'], ['ENG', 'eng|english|inglese'], ['FRE', 'fre|fra|french|francese'],
  ['GER', 'ger|deu|german|tedesco'], ['SPA', 'spa|esp|spanish|spagnolo'], ['POR', 'por|portuguese|portoghese'],
  ['JPN', 'jpn|japanese|giapponese'], ['KOR', 'kor|korean|coreano'], ['CHI', 'chi|zho|chinese|cinese'],
  ['RUS', 'rus|russian|russo'], ['ARA', 'ara|arabic|arabo'], ['POL', 'pol|polish|polacco'], ['NLD', 'nld|dut|dutch|olandese'], ['MULTI', 'multi']
]
const subWord = subLanguages.flatMap(([, words]) => words.split('|')).join('|')
const subList = `(?:${subWord})(?![a-z])(?:[\\s.,/()_-]+(?:${subWord})(?![a-z]))*`
const subAfter = new RegExp(`(?:\\bsub(?:s|bed|titles?)?|\\bsottotitoli|💬)[\\s.:/()_-]*(${subList})`, 'gi')
const subBefore = new RegExp(`\\b(${subList})[\\s._-]+subs?\\b`, 'gi')

function extractEmbeddedSubs(raw: Record<string, unknown>, label: string): string[] | undefined {
  const found = new Set<string>()
  const addLanguages = (value: string): void => {
    for (const word of value.match(/[a-z]+/gi) ?? []) {
      const code = subLanguages.find(([, words]) => new RegExp(`^(?:${words})$`, 'i').test(word))?.[0]
      if (code) found.add(code)
    }
  }
  if (Array.isArray(raw.subtitles) && raw.subtitles.length) {
    for (const item of raw.subtitles) {
      const lang = text(item) ?? text(record(item)?.lang) ?? text(record(item)?.language)
      if (lang) addLanguages(lang)
    }
    if (!found.size) found.add('SUB')
  }
  const clean = label.replace(/\[[^\]]*\]/g, (group) => /^\[subs?please\]$/i.test(group) ? '' : group)
  if (/\bmulti[ .-]?sub(?:s|titles)?\b/i.test(clean)) found.add('MULTI')
  for (const match of clean.matchAll(subAfter)) addLanguages(match[1])
  for (const match of clean.matchAll(subBefore)) addLanguages(match[1])
  if (found.size > 1) found.delete('SUB')
  if (!found.size && /\b(?:soft[ .-]?subs?|hard[ .-]?subs?|subbed|subs|subtitles|dual[ .-]?subs?)\b/i.test(clean)) found.add('SUB')
  return found.size ? [...found] : undefined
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
  const bitrate = /\b(\d+(?:[.,]\d+)?)\s*(mbps|kbps)\b/i.exec(label)
  const mbps = bitrate ? Math.round(Number(bitrate[1].replace(',', '.')) * (/^k/i.test(bitrate[2]) ? 0.1 : 100)) / 100 : 0
  const sourceLabel = label.replace(/\.ts$/gm, '')
  return {
    addonName, url, title: description ?? filename ?? name ?? addonName, filename,
    sizeBytes: size ? Math.round(Number(size[1].replace(',', '.')) * 1024 ** (/^g/i.test(size[2]) ? 3 : 2)) : videoSize,
    resolution: /\b(?:2160p?|4k|uhd)\b/i.test(label) ? '2160p' : /\b(?:1080[pi]?|full[ .-]?hd)\b/i.test(label) ? '1080p' : /\b720p?\b/i.test(label) ? '720p' : /\b(?:sd|480p|576p)\b/i.test(label) ? 'sd' : '?',
    hdr: /\b(?:dv|dovi|dolby[ .-]?vision)\b/i.test(label) ? 'DV' : /\bhdr10\+/i.test(label) ? 'HDR10+' : /\bhdr(?:10)?\b/i.test(label) ? 'HDR' : null,
    remux: /\b(?:br)?remux\b/i.test(label),
    codec: /\bav1\b/i.test(label) ? 'AV1' : /\b(?:hevc|[xh][ .-]?265)\b/i.test(label) ? 'HEVC' : /\bvp9\b/i.test(label) ? 'VP9' : /\b(?:avc|[xh][ .-]?264)\b/i.test(label) ? 'AVC' : /\bvc[ .-]?1\b/i.test(label) ? 'VC-1' : /\bmpeg[ .-]?2\b/i.test(label) ? 'MPEG-2' : /\b(?:xvid|divx)\b/i.test(label) ? 'XviD' : undefined,
    publisher: extractPublisher(filename, description),
    bitDepth: /\b(?:10[ .-]?bit|hi10p?|main10)\b/i.test(label) ? 10 : undefined,
    bitrateMbps: mbps > 0 && Number.isFinite(mbps) ? mbps : undefined,
    lowQualitySource: /\b(?:hd)?cam\b/i.test(sourceLabel) ? 'CAM' : /\b(?:hd)?(?:ts|telesync|tc|telecine)\b/i.test(sourceLabel) ? 'TS' : /\b(?:(?:dvd)?scr(?:eener)?|workprint)\b/i.test(sourceLabel) ? 'SCR' : undefined,
    embeddedSubs: extractEmbeddedSubs(stream, label),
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
      score[b.resolution] - score[a.resolution] ||
      Number(b.remux) - Number(a.remux) || (b.sizeBytes ?? 0) - (a.sizeBytes ?? 0))
    .filter((stream) => {
      if (!stream.filename || !stream.sizeBytes) return true
      const key = `${stream.addonName}:${stream.sizeBytes}:${stream.filename.toLowerCase()}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
}

export function pickNextEpisodeStream(candidates: StreamCandidate[], bingeGroup?: string): StreamCandidate | null {
  return (bingeGroup ? candidates.find((candidate) => candidate.bingeGroup === bingeGroup) : undefined) ?? candidates[0] ?? null
}
