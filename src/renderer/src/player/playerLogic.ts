import type {
  Chapter,
  Episode,
  MediaTrack,
  Settings,
  SkipSegment,
  SkipSegments,
  StreamCandidate
} from '@shared/types'
import { playerStrings } from './strings'

const LANG_EQUIV: Record<string, string> = {
  ita: 'ita',
  it: 'ita',
  eng: 'eng',
  en: 'eng',
  fra: 'fra',
  fre: 'fra',
  fr: 'fra',
  spa: 'spa',
  es: 'spa',
  deu: 'deu',
  ger: 'deu',
  de: 'deu',
  por: 'por',
  pt: 'por',
  jpn: 'jpn',
  ja: 'jpn',
  kor: 'kor',
  ko: 'kor',
  rus: 'rus',
  ru: 'rus',
  zho: 'zho',
  chi: 'zho',
  zh: 'zho'
}

export function canonicalLang(code?: string): string {
  if (!code) return ''
  const base = code.trim().toLowerCase().split(/[-_]/)[0]
  return LANG_EQUIV[base] ?? base
}

export function matchesLangPreference(trackLang: string | undefined, preferred: string[]): boolean {
  const normTrack = canonicalLang(trackLang)
  if (!normTrack) return false
  return preferred.some((pref) => canonicalLang(pref) === normTrack)
}

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00'
  const total = Math.floor(seconds)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const ss = String(s).padStart(2, '0')
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${ss}`
  }
  return `${m}:${ss}`
}

export function formatRemainingTime(positionSec: number, durationSec: number): string {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return '-0:00'
  const remaining = Math.max(0, durationSec - Math.max(0, positionSec))
  return `-${formatTime(remaining)}`
}

export function formatSubDelayLabel(delaySec: number): string {
  const rounded = Math.round(delaySec * 10) / 10
  if (!Number.isFinite(rounded) || Math.abs(rounded) < 0.05) {
    return playerStrings.delayZero
  }
  const absFormatted = Math.abs(rounded).toFixed(1).replace('.', ',')
  if (rounded > 0) {
    return `Sottotitoli in ritardo di ${absFormatted} s`
  }
  return `Sottotitoli in anticipo di ${absFormatted} s`
}

export function formatChannels(channels?: number): string {
  if (!channels || channels <= 0) return ''
  if (channels === 1) return 'Mono'
  if (channels === 2) return '2.0'
  if (channels === 6) return '5.1'
  if (channels === 8) return '7.1'
  return `${channels} ch`
}

export function formatEpisodeSubtitle(episode?: Episode): string {
  if (!episode) return ''
  const tag = playerStrings.episodeShort(episode.season, episode.episode)
  return episode.title ? `${tag} – ${episode.title}` : tag
}

// MERGE: switch to shared/skipChapters
const INTRO_RE = /(^|\s)(Intro|Introduction|OP|Opening|Sigla)(?![\s:]+End)(\s|:|$)/i
const RECAP_RE = /(^|\s)(Recap|Riassunto|Previously(?:\s+on)?)(?![\s:]+End)(\s|:|$)/i
const CREDITS_RE = /(^|\s)(Credits?|ED|Ending|Outro|Titoli\s+di\s+coda)(?![\s:]+End)(\s|:|$)/i

// MERGE: switch to shared/skipChapters
export function detectChapterSegments(chapters: Chapter[], durationSec: number): SkipSegments {
  if (!chapters.length) return {}
  const sorted = [...chapters].sort((a, b) => a.timeSec - b.timeSec)
  const result: SkipSegments = {}

  for (let i = 0; i < sorted.length; i++) {
    const ch = sorted[i]
    const startSec = Math.max(0, ch.timeSec)
    const nextStart = i + 1 < sorted.length ? sorted[i + 1].timeSec : durationSec
    const endSec = Math.max(startSec, nextStart)
    if (endSec <= startSec) continue

    if (!result.recap && RECAP_RE.test(ch.title)) {
      result.recap = { startSec, endSec }
    } else if (!result.intro && INTRO_RE.test(ch.title)) {
      result.intro = { startSec, endSec }
    } else if (!result.credits && CREDITS_RE.test(ch.title)) {
      result.credits = { startSec, endSec }
    }
  }

  return result
}

export function mergeSkipSegments(
  remote: SkipSegments | null | undefined,
  chapterBased: SkipSegments
): SkipSegments {
  return {
    recap: remote?.recap ?? chapterBased.recap,
    intro: remote?.intro ?? chapterBased.intro,
    credits: remote?.credits ?? chapterBased.credits
  }
}

export interface ActiveSkipSegment {
  kind: 'intro' | 'recap'
  segment: SkipSegment
}

export function getActiveSkipSegment(
  segments: SkipSegments,
  positionSec: number
): ActiveSkipSegment | null {
  if (!Number.isFinite(positionSec) || positionSec < 0) return null
  if (
    segments.recap &&
    positionSec >= segments.recap.startSec &&
    positionSec < segments.recap.endSec - 0.5
  ) {
    return { kind: 'recap', segment: segments.recap }
  }
  if (
    segments.intro &&
    positionSec >= segments.intro.startSec &&
    positionSec < segments.intro.endSec - 0.5
  ) {
    return { kind: 'intro', segment: segments.intro }
  }
  return null
}

export function isInNextEpisodeWindow(
  segments: SkipSegments,
  positionSec: number,
  durationSec: number
): boolean {
  if (!Number.isFinite(positionSec) || !Number.isFinite(durationSec) || durationSec <= 0) {
    return false
  }
  if (segments.credits && positionSec >= segments.credits.startSec) {
    return true
  }
  return durationSec > 30 && positionSec >= durationSec - 30
}

export function findNextEpisode(
  videos: Episode[] | undefined,
  current: Episode | undefined
): Episode | null {
  if (!videos || videos.length === 0 || !current) return null
  const idx = videos.findIndex(
    (ep) =>
      ep.id === current.id || (ep.season === current.season && ep.episode === current.episode)
  )
  if (idx === -1 || idx + 1 >= videos.length) return null
  return videos[idx + 1]
}

export function pickStreamForBinge(
  streams: StreamCandidate[],
  preferredBingeGroup?: string
): StreamCandidate | null {
  if (!streams.length) return null
  if (preferredBingeGroup) {
    const match = streams.find((s) => s.bingeGroup === preferredBingeGroup)
    if (match) return match
  }
  return streams[0]
}

export function shouldAutoFetchExternalSub(
  settings: Settings,
  audioTracks: MediaTrack[],
  selectedAid: number | null,
  subTracks: MediaTrack[]
): boolean {
  if (settings.subsMode === 'off') return false

  const hasPreferredEmbeddedSub = subTracks.some(
    (t) => !t.external && matchesLangPreference(t.lang, settings.preferredSubs)
  )
  if (hasPreferredEmbeddedSub) return false

  if (settings.subsMode === 'always') return true

  // subsMode === 'auto': fetch subs when active audio is not the primary preferred audio language
  const primaryAudio = settings.preferredAudio.length > 0 ? [settings.preferredAudio[0]] : []
  if (primaryAudio.length === 0) return false
  const activeAudio =
    audioTracks.find((t) => t.id === selectedAid) ?? audioTracks.find((t) => t.default) ?? audioTracks[0]
  if (!activeAudio) return true
  return !matchesLangPreference(activeAudio.lang, primaryAudio)
}

export function getNextSubTrackId(
  subTracks: MediaTrack[],
  selectedSid: number | null
): number | null {
  if (subTracks.length === 0) return null
  if (selectedSid === null) return subTracks[0].id
  const idx = subTracks.findIndex((t) => t.id === selectedSid)
  if (idx === -1 || idx === subTracks.length - 1) return null
  return subTracks[idx + 1].id
}
