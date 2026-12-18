import type {
  Episode,
  MediaTrack,
  Settings,
  SkipSegment,
  SkipSegments,
  StreamCandidate,
  SubtitleCandidate
} from '@shared/types'
import { episodeCode } from '../lib/episodes'
import { normalizePublisher, type PreviousSourceRef } from '../lib/previousSource'
import { getLanguageNameIt, playerStrings } from './strings'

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

export { detectChapterSegments } from '@shared/skipChapters'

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

export function hasReachedRecognisedCredits(segments: SkipSegments, positionSec: number): boolean {
  return Boolean(segments.credits) && Number.isFinite(positionSec) && positionSec >= segments.credits!.startSec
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

export function buildNextEpisodeTitle(currentTitle: string, nextEpisode: Episode, seriesName?: string): string {
  const base =
    seriesName?.trim() || currentTitle.replace(/\s*·\s*S\d+\s*E\d+$/i, '').trim() || currentTitle
  return `${base} · ${episodeCode(nextEpisode)}`
}

export function pickStreamForBinge(
  streams: StreamCandidate[],
  preferred?: PreviousSourceRef | string | null
): StreamCandidate | null {
  const ref = typeof preferred === 'string' ? { bingeGroup: preferred } : preferred
  const publisher = normalizePublisher(ref?.publisher)
  // Same rule as matchesPreviousSource: bingeGroup only counts when no publisher is known.
  const match = publisher
    ? streams.find((s) => normalizePublisher(s.publisher) === publisher)
    : ref?.bingeGroup ? streams.find((s) => s.bingeGroup === ref.bingeGroup) : undefined
  return match ?? streams[0] ?? null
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

export interface SubtitleOption {
  key: string
  kind: 'embedded' | 'external-track' | 'external-candidate'
  lang?: string
  langName: string
  label: string
  detail?: string
  badges: string[]
  selected: boolean
  track?: MediaTrack
  candidate?: SubtitleCandidate
}

export interface GroupedSubtitleOptions {
  embedded: SubtitleOption[]
  downloaded: SubtitleOption[]
}

const FORCED_RE = /\b(forced|forzat[io])\b/i
const SDH_RE = /\b(sdh|hi|cc|hearing[\s._-]*impaired|non[\s._-]*udenti)\b/i

function detectSubBadges(title?: string, forced?: boolean): string[] {
  const badges: string[] = []
  if (forced || (title && FORCED_RE.test(title))) badges.push(playerStrings.forcedBadge)
  if (title && SDH_RE.test(title)) badges.push(playerStrings.sdhBadge)
  return badges
}

// Unknown language + title: the title alone identifies the track better than "Sconosciuta: …".
export function formatTrackLabel(lang: string | undefined, title?: string): string {
  const langName = getLanguageNameIt(lang)
  const clean = title?.trim()
  if (!clean || clean.toLowerCase() === langName.toLowerCase()) return langName
  return lang ? `${langName}: ${clean}` : clean
}

// Same label on several tracks: add #n so the user can tell them apart.
export function disambiguateLabels<T extends { label: string }>(items: T[]): T[] {
  const total = new Map<string, number>()
  for (const { label } of items) total.set(label, (total.get(label) ?? 0) + 1)
  const seen = new Map<string, number>()
  return items.map((item) => {
    if ((total.get(item.label) ?? 0) < 2) return item
    const n = (seen.get(item.label) ?? 0) + 1
    seen.set(item.label, n)
    return { ...item, label: `${item.label} #${n}` }
  })
}

export function sortSubtitleOptions(
  subTracks: MediaTrack[],
  externalSubs: SubtitleCandidate[],
  preferredSubs: string[],
  selectedSid: number | null
): GroupedSubtitleOptions {
  const prefOrder: string[] = []
  for (const raw of preferredSubs) {
    const canon = canonicalLang(raw)
    if (canon && !prefOrder.includes(canon)) prefOrder.push(canon)
  }

  const compare = (a: SubtitleOption, b: SubtitleOption): number => {
    const aCanon = canonicalLang(a.lang)
    const bCanon = canonicalLang(b.lang)
    const aIdx = aCanon ? prefOrder.indexOf(aCanon) : -1
    const bIdx = bCanon ? prefOrder.indexOf(bCanon) : -1
    const aRank = aIdx >= 0 ? aIdx : prefOrder.length
    const bRank = bIdx >= 0 ? bIdx : prefOrder.length
    if (aRank !== bRank) return aRank - bRank
    if (Boolean(aCanon) !== Boolean(bCanon)) return aCanon ? -1 : 1
    const langCmp = a.langName.localeCompare(b.langName, 'it', { sensitivity: 'base' })
    if (langCmp !== 0) return langCmp
    // Within the same language in 'Scaricati', keep already-loaded mpv tracks before candidates.
    if (a.kind !== b.kind) return a.kind === 'external-track' ? -1 : 1
    if (a.candidate && b.candidate && Boolean(a.candidate.isHashMatch) !== Boolean(b.candidate.isHashMatch)) {
      return a.candidate.isHashMatch ? -1 : 1
    }
    return 0
  }

  const embedded: SubtitleOption[] = []
  const downloaded: SubtitleOption[] = []
  const seenUrls = new Set<string>()
  const seenExtKeys = new Set<string>()

  for (const track of subTracks) {
    const langName = getLanguageNameIt(track.lang)
    const option: SubtitleOption = {
      key: `track:${track.id}`,
      kind: track.external ? 'external-track' : 'embedded',
      lang: track.lang,
      langName,
      label: formatTrackLabel(track.lang, track.title),
      badges: detectSubBadges(track.title, track.forced),
      selected: track.id === selectedSid,
      track
    }
    if (track.external) {
      const url = track.externalFilename?.trim()
      if (url) seenUrls.add(url)
      const release = (track.title ?? '').trim().toLowerCase()
      if (release) seenExtKeys.add(`${canonicalLang(track.lang)}|${release}`)
      downloaded.push(option)
    } else {
      embedded.push(option)
    }
  }

  // Hash-matched candidates first so dedupe preserves the exact match over a generic duplicate.
  const orderedCandidates = [...externalSubs].sort(
    (a, b) => Number(Boolean(b.isHashMatch)) - Number(Boolean(a.isHashMatch))
  )
  for (const sub of orderedCandidates) {
    const url = sub.url.trim()
    if (url && seenUrls.has(url)) continue
    const releaseRaw = sub.label || sub.filename
    const release = (releaseRaw ?? '').trim().toLowerCase()
    const dedupeKey = release ? `${canonicalLang(sub.lang)}|${release}` : ''
    if (dedupeKey && seenExtKeys.has(dedupeKey)) continue
    if (url) seenUrls.add(url)
    if (dedupeKey) seenExtKeys.add(dedupeKey)
    const langName = getLanguageNameIt(sub.lang)
    const detail = [sub.addonName, sub.isHashMatch && playerStrings.exactSubtitleMatch]
      .filter(Boolean)
      .join(' · ')
    downloaded.push({
      key: `ext:${sub.id}`,
      kind: 'external-candidate',
      lang: sub.lang,
      langName,
      label: formatTrackLabel(sub.lang, releaseRaw),
      detail: detail || undefined,
      badges: detectSubBadges(releaseRaw),
      selected: false,
      candidate: sub
    })
  }

  embedded.sort(compare)
  downloaded.sort(compare)
  return { embedded: disambiguateLabels(embedded), downloaded }
}

export type AutoplayStep = 'idle' | 'wait' | 'tick' | 'play'

/**
 * Decides what the next-episode countdown should do. Any resolution error stops the
 * automatic flow ('idle'): the user must retry explicitly (prevents endless stream searches).
 */
export function getAutoplayStep(input: {
  countdownSec: number | null
  hasNext: boolean
  resolving: boolean
  hasError: boolean
  paused: boolean
  status: string
}): AutoplayStep {
  if (input.countdownSec === null || !input.hasNext || input.hasError) return 'idle'
  if (input.resolving) return 'wait'
  if (input.paused && input.status !== 'ended') return 'wait'
  return input.countdownSec <= 0 ? 'play' : 'tick'
}

/** Where "Riprova" should resume: the point reached before the error, else the original start. */
export function getRetryStartAt(positionSec: number, originalStartAtSec?: number): number | undefined {
  if (Number.isFinite(positionSec) && positionSec > 5) return Math.floor(positionSec)
  return originalStartAtSec
}

export async function executeSubtitleSearch<T extends SubtitleCandidate = SubtitleCandidate>(params: {
  find: () => Promise<T[]>
  autoAddBest: boolean
  isCurrent: () => boolean
  onStart: () => void
  onResults: (results: T[], autoSelect?: T) => void
  onError: () => void
  onFinish: () => void
}): Promise<void> {
  params.onStart()
  try {
    const results = await params.find()
    if (!params.isCurrent()) return
    params.onResults(results, params.autoAddBest && results.length > 0 ? results[0] : undefined)
  } catch {
    if (!params.isCurrent()) return
    params.onError()
  } finally {
    if (params.isCurrent()) params.onFinish()
  }
}

export async function resolveAndOpenEpisode(params: {
  findStreams: () => Promise<StreamCandidate[]>
  preferredSource?: PreviousSourceRef | null
  isCurrent: () => boolean
  onStart: () => void
  onOpen: (stream: StreamCandidate) => Promise<void>
  onFail: () => void
  onFinish: () => void
}): Promise<void> {
  params.onStart()
  try {
    const streams = await params.findStreams()
    if (!params.isCurrent()) return
    const chosen = pickStreamForBinge(streams, params.preferredSource)
    if (!chosen) {
      params.onFail()
      return
    }
    await params.onOpen(chosen)
  } catch {
    if (!params.isCurrent()) return
    params.onFail()
  } finally {
    if (params.isCurrent()) params.onFinish()
  }
}
