import type { Chapter, MediaTrack, PlayerState } from '@shared/types'

export interface InitialStateOptions {
  volume?: number
  subDelay?: number
  hdrEnabled?: boolean
  fullscreen?: boolean
  sessionSeq?: number
}

export function createInitialPlayerState(opts: InitialStateOptions = {}): PlayerState {
  return {
    status: 'loading',
    positionSec: 0,
    durationSec: 0,
    paused: false,
    volume: opts.volume ?? 100,
    muted: false,
    audioTracks: [],
    subTracks: [],
    selectedAid: null,
    selectedSid: null,
    subDelay: opts.subDelay ?? 0,
    hdrActive: false,
    bufferingPct: 0,
    chapters: [],
    bufferedSec: 0,
    fullscreen: opts.fullscreen ?? false,
    hdrEnabled: opts.hdrEnabled ?? true,
    fileLoaded: false,
    sessionSeq: opts.sessionSeq ?? 1
  }
}

interface RawMpvTrack {
  id?: unknown
  type?: unknown
  lang?: unknown
  title?: unknown
  codec?: unknown
  external?: unknown
  'external-filename'?: unknown
  default?: unknown
  forced?: unknown
  selected?: unknown
  'demux-channel-count'?: unknown
  'audio-channels'?: unknown
}

interface ParsedTrackList {
  audioTracks: MediaTrack[]
  subTracks: MediaTrack[]
  /** Whether mpv reported the `selected` flag (absent in old fixtures). */
  hasAudioSelectedFlag: boolean
  hasSubSelectedFlag: boolean
  selectedAid: number | null
  selectedSid: number | null
}

function parseTrackList(raw: unknown): ParsedTrackList {
  const audioTracks: MediaTrack[] = []
  const subTracks: MediaTrack[] = []
  const out: ParsedTrackList = {
    audioTracks,
    subTracks,
    hasAudioSelectedFlag: false,
    hasSubSelectedFlag: false,
    selectedAid: null,
    selectedSid: null
  }
  if (!Array.isArray(raw)) return out

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const t = item as RawMpvTrack
    if (typeof t.id !== 'number') continue
    if (t.type !== 'audio' && t.type !== 'sub') continue

    const channels =
      typeof t['demux-channel-count'] === 'number'
        ? t['demux-channel-count']
        : typeof t['audio-channels'] === 'number'
          ? t['audio-channels']
          : undefined

    const track: MediaTrack = {
      id: t.id,
      type: t.type,
      lang: typeof t.lang === 'string' && t.lang ? t.lang : undefined,
      title: typeof t.title === 'string' && t.title ? t.title : undefined,
      codec: typeof t.codec === 'string' && t.codec ? t.codec : undefined,
      channels,
      external: t.external === true,
      externalFilename:
        typeof t['external-filename'] === 'string' && t['external-filename']
          ? t['external-filename']
          : undefined,
      default: t.default === true,
      forced: t.forced === true
    }

    const isAudio = t.type === 'audio'
    ;(isAudio ? audioTracks : subTracks).push(track)
    if (typeof t.selected === 'boolean') {
      if (isAudio) out.hasAudioSelectedFlag = true
      else out.hasSubSelectedFlag = true
      if (t.selected) {
        if (isAudio) out.selectedAid = t.id
        else out.selectedSid = t.id
      }
    }
  }

  return out
}

function parseChapterList(raw: unknown): Chapter[] {
  if (!Array.isArray(raw)) return []
  const chapters: Chapter[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const ch = item as { title?: unknown; time?: unknown }
    if (typeof ch.time !== 'number' || !Number.isFinite(ch.time)) continue
    chapters.push({
      title: typeof ch.title === 'string' ? ch.title : '',
      timeSec: Math.max(0, ch.time)
    })
  }
  return chapters
}

function parseTrackSelection(raw: unknown): number | null {
  if (typeof raw === 'string' && /^\d+$/.test(raw)) raw = Number(raw)
  return typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? raw : null
}

export function isHdrGamma(gamma: unknown): boolean {
  if (typeof gamma !== 'string') return false
  const norm = gamma.toLowerCase()
  return norm === 'pq' || norm === 'hlg'
}

export interface ReduceContext {
  hdrEnabled: boolean
  /** Gamma of the decoded source (video-params). */
  lastVideoGamma?: string | null
  /** Gamma of the actual output (video-target-params); null/undefined = unknown. */
  lastTargetGamma?: string | null
}

/**
 * HDR indicator: HDR enabled in settings AND the source is PQ/HLG AND, when known,
 * the output is PQ/HLG too (tone-mapping to an SDR display is not "HDR active").
 */
export function computeHdrActive(
  hdrEnabled: boolean,
  sourceGamma: unknown,
  targetGamma?: unknown
): boolean {
  if (!hdrEnabled || !isHdrGamma(sourceGamma)) return false
  if (typeof targetGamma !== 'string') return true
  return isHdrGamma(targetGamma)
}

export function reduceMpvProperty(
  state: PlayerState,
  name: string,
  data: unknown,
  context: ReduceContext
): PlayerState {
  switch (name) {
    case 'time-pos': {
      if (typeof data !== 'number' || !Number.isFinite(data)) return state
      return { ...state, positionSec: Math.max(0, data) }
    }
    case 'duration': {
      if (typeof data !== 'number' || !Number.isFinite(data)) return state
      return { ...state, durationSec: Math.max(0, data) }
    }
    case 'pause': {
      if (typeof data !== 'boolean') return state
      const status =
        state.status === 'buffering' ||
        state.status === 'loading' ||
        state.status === 'error' ||
        state.status === 'ended'
          ? state.status
          : data
            ? 'paused'
            : 'playing'
      return { ...state, paused: data, status }
    }
    case 'volume': {
      if (typeof data !== 'number' || !Number.isFinite(data)) return state
      return { ...state, volume: Math.max(0, Math.min(130, Math.round(data))) }
    }
    case 'mute': {
      if (typeof data !== 'boolean') return state
      return { ...state, muted: data }
    }
    case 'track-list': {
      const p = parseTrackList(data)
      return {
        ...state,
        audioTracks: p.audioTracks,
        subTracks: p.subTracks,
        selectedAid: p.hasAudioSelectedFlag ? p.selectedAid : state.selectedAid,
        selectedSid: p.hasSubSelectedFlag ? p.selectedSid : state.selectedSid
      }
    }
    case 'aid': {
      // 'auto': the effective track comes from track-list `selected`
      if (data === 'auto') return state
      return { ...state, selectedAid: parseTrackSelection(data) }
    }
    case 'sid': {
      if (data === 'auto') return state
      return { ...state, selectedSid: parseTrackSelection(data) }
    }
    case 'sub-delay': {
      if (typeof data !== 'number' || !Number.isFinite(data)) return state
      return { ...state, subDelay: Math.round(data * 100) / 100 }
    }
    case 'chapter-list': {
      return { ...state, chapters: parseChapterList(data) }
    }
    case 'paused-for-cache': {
      if (typeof data !== 'boolean') return state
      if (state.status === 'error' || state.status === 'ended') return state
      if (data) {
        return { ...state, status: 'buffering' }
      }
      if (!state.fileLoaded) {
        return state
      }
      return { ...state, status: state.paused ? 'paused' : 'playing', bufferingPct: 100 }
    }
    case 'cache-buffering-state': {
      if (typeof data !== 'number' || !Number.isFinite(data)) return state
      return { ...state, bufferingPct: Math.max(0, Math.min(100, Math.round(data))) }
    }
    case 'demuxer-cache-time': {
      if (typeof data !== 'number' || !Number.isFinite(data)) return state
      return { ...state, bufferedSec: Math.max(0, data) }
    }
    case 'video-params': {
      const gamma =
        data && typeof data === 'object'
          ? (data as { gamma?: unknown }).gamma
          : undefined
      return {
        ...state,
        hdrEnabled: context.hdrEnabled,
        hdrActive: computeHdrActive(context.hdrEnabled, gamma, context.lastTargetGamma)
      }
    }
    case 'video-target-params': {
      // Actual output colorspace: HDR is only "active" when mpv outputs PQ/HLG.
      return {
        ...state,
        hdrEnabled: context.hdrEnabled,
        hdrActive: computeHdrActive(
          context.hdrEnabled,
          context.lastVideoGamma,
          context.lastTargetGamma
        )
      }
    }
    case 'eof-reached': {
      if (data === true) {
        if (!state.fileLoaded || state.status === 'error') return state
        return { ...state, status: 'ended', paused: true }
      }
      if (data === false && state.status === 'ended') {
        return { ...state, status: state.paused ? 'paused' : 'playing' }
      }
      return state
    }
    default:
      return state
  }
}

export function reduceFileLoaded(state: PlayerState): PlayerState {
  const nextStatus =
    state.status === 'loading' || state.status === 'idle'
      ? state.paused
        ? 'paused'
        : 'playing'
      : state.status
  return {
    ...state,
    fileLoaded: true,
    status: nextStatus,
    error: undefined
  }
}

export function reduceEndFile(
  state: PlayerState,
  reason: string,
  errorMessage?: string
): PlayerState {
  if (reason === 'eof') {
    return { ...state, status: 'ended', paused: true }
  }
  if (reason === 'error') {
    return {
      ...state,
      status: 'error',
      error:
        errorMessage ??
        "Impossibile riprodurre questo flusso. Riprova o scegli un'altra fonte."
    }
  }
  return state
}
