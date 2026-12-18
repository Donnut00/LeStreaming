export type MediaType = 'movie' | 'series'

export interface MetaPreview {
  id: string
  type: MediaType
  name: string
  poster?: string
  background?: string
  year?: number
  rating?: number
  genres?: string[]
}

export interface Episode {
  id: string
  season: number
  episode: number
  title: string
  overview?: string
  thumbnail?: string
  released?: string
  runtimeMin?: number
}

export interface MetaDetail extends MetaPreview {
  description: string
  runtimeMin?: number
  released?: string
  cast?: string[]
  logo?: string
  videos?: Episode[]
}

export interface CatalogExtraDef {
  name: string
  isRequired?: boolean
  options?: string[]
  optionsLimit?: number
}

export interface StremioCatalogDef {
  type: MediaType | string
  id: string
  name?: string
  extra?: CatalogExtraDef[]
}

export type StremioResource =
  | string
  | {
      name: string
      types?: string[]
      idPrefixes?: string[]
    }

export interface StremioManifest {
  id: string
  version: string
  name: string
  description?: string
  logo?: string
  types: string[]
  resources: StremioResource[]
  catalogs: StremioCatalogDef[]
  idPrefixes?: string[]
  behaviorHints?: {
    configurable?: boolean
    configurationRequired?: boolean
    adult?: boolean
  }
}

export interface CatalogRow {
  key: string
  addonId: string
  type: MediaType
  catalogId: string
  title: string
  extraSupported: {
    search: boolean
    skip: boolean
    genre: boolean
  }
  genres?: string[]
  genreRequired?: boolean
}

export interface CatalogPage {
  items: MetaPreview[]
  hasMore: boolean
  nextSkip: number
  /** True when the provider errored (distinct from an empty page). */
  failed?: boolean
}

export interface InstalledAddon {
  id: string
  /** Secret-bearing URL (may embed keys/passwords): never log. */
  manifestUrl: string
  manifest: StremioManifest
  enabled: boolean
  kind: 'stremio' | 'native'
  order: number
  configurable: boolean
}

export type Resolution = '2160p' | '1080p' | '720p' | 'sd' | '?'
export type HdrFormat = 'DV' | 'HDR10+' | 'HDR' | null

export interface StreamCandidate {
  addonId?: string
  addonName: string
  url: string
  title: string
  filename?: string
  sizeBytes?: number
  resolution: Resolution
  hdr: HdrFormat
  remux: boolean
  codec?: string
  publisher?: string
  bitDepth?: 8 | 10
  bitrateMbps?: number
  lowQualitySource?: 'CAM' | 'TS' | 'SCR'
  embeddedSubs?: string[]
  audio?: string
  languages: string[]
  cached: boolean
  videoHash?: string
  videoSize?: number
  bingeGroup?: string
  proxyHeaders?: {
    request?: Record<string, string>
    response?: Record<string, string>
  }
}

export interface SubtitleCandidate {
  id: string
  url: string
  lang: string
  label?: string
  addonName?: string
  isHashMatch?: boolean
  filename?: string
}

export interface Progress {
  videoId: string
  metaId: string
  type: MediaType
  positionSec: number
  durationSec: number
  updatedAt: number
}

export interface ContinueWatchingItem {
  meta: MetaPreview
  videoId: string
  progress?: Progress
  nextEpisode?: Episode
  updatedAt: number
}

export interface Watched {
  videoId: string
  metaId: string
  watchedAt: number
}

export interface WatchLaterItem extends MetaPreview {
  addedAt?: number
}

export interface LibraryStatus {
  watched: boolean
  watchLater: boolean
  inProgress: boolean
}

export interface HistoryItem {
  videoId: string
  metaId: string
  type: MediaType
  title: string
  poster?: string
  watchedAt: number
  season?: number
  episode?: number
}

export interface SeriesWatchStat {
  metaId: string
  name: string
  poster?: string
  watchSec: number
  episodesWatched: number
}

/** Personal rating from 1.0 to 10.0, rounded to two decimal places. */
export type RatingScore = number
/** The ID is the metaId for a title rating and the videoId for an episode rating. */
export interface Rating {
  id: string
  metaId: string
  kind: 'title' | 'episode'
  score: RatingScore
  ratedAt: number
  season?: number
  episode?: number
  /** Title preview cached for the library (title ratings only). */
  meta?: MetaPreview
}
export interface SetRatingInput {
  metaId: string
  /** Present = episode rating; absent = rating of the whole title. */
  videoId?: string
  /** null removes the rating. */
  score: number | null
  meta?: MetaPreview
  season?: number
  episode?: number
}

export interface Stats {
  totalWatchSec: number
  moviesCount: number
  episodesCount: number
  perSeries: SeriesWatchStat[]
  last30DaysSec: number
}

export type SubsMode = 'auto' | 'always' | 'off'
export type MaxQuality = '2160p' | '1080p' | '720p'
export type TextSize = 'normal' | 'large' | 'xlarge'

export interface SubStyle {
  scale: number
  posPercent: number
  color: string
  opacity: number
  backColor: string
  backOpacity: number
}

export interface TorrentioConfig {
  providers: string[]
  sort: 'quality' | 'qualitysize' | 'seeders' | 'size'
  languages: string[]
  qualityfilter: string[]
  limit?: number
  minseeders?: number
  sizefilter?: string
  debridoptions: string[]
}

export type AioStreamsState = {
  instance: string
  /** True once a remote AIOStreams configuration exists (its uuid lives in the main-process SecretStore only). */
  configured: boolean
  hasPassword: boolean
  lastSyncedAt?: number
  /** Internal (not secret): instance the stored uuid was created on, and the installed addon id. */
  provisionedInstance?: string
  addonId?: string
  /** Presets of the imported config that the instance refused and were left out (names only). */
  skippedPresets?: string[]
}

export interface Settings {
  downloadDir: string
  searchHistory: string[]
  language: 'it-IT'
  preferredAudio: string[]
  preferredSubs: string[]
  subsMode: SubsMode
  subStyle: SubStyle
  defaultSubDelay: number
  player: {
    hdr: boolean
    volume: number
    muted?: boolean
    hwdec: 'auto-safe' | 'd3d11va' | 'no'
    maxQuality: MaxQuality
    autoplayNext: boolean
  }
  ui: {
    textSize: TextSize
  }
  tutorials: {
    enabled: boolean
    seen: Record<string, boolean>
  }
  debrid: {
    service: 'alldebrid'
  }
  sources: {
    includeUncached: boolean
  }
  keys: {
    traktClientId?: string
  }
  torrentio: TorrentioConfig
  aiostreams: AioStreamsState
  /** Torrentio is auto-installed only once; never again after a manual uninstall. */
  torrentioSeeded: boolean
  onboardingCompleted: boolean
}

export const DEFAULT_SETTINGS: Settings = {
  downloadDir: '',
  searchHistory: [],
  language: 'it-IT',
  preferredAudio: ['ita', 'eng'],
  preferredSubs: ['ita'],
  subsMode: 'auto',
  subStyle: {
    scale: 1.0,
    posPercent: 95,
    color: '#FFFFFF',
    opacity: 1,
    backColor: '#000000',
    backOpacity: 0.55
  },
  defaultSubDelay: 0,
  player: {
    hdr: true,
    volume: 100,
    hwdec: 'auto-safe',
    maxQuality: '2160p',
    autoplayNext: true
  },
  ui: {
    textSize: 'normal'
  },
  tutorials: {
    enabled: true,
    seen: {}
  },
  debrid: {
    service: 'alldebrid'
  },
  sources: {
    includeUncached: false
  },
  keys: {},
  torrentio: {
    providers: [],
    sort: 'qualitysize',
    languages: ['italian'],
    qualityfilter: ['scr', 'cam'],
    debridoptions: ['nodownloadlinks', 'nocatalog']
  },
  aiostreams: {
    instance: 'https://aiostreamsfortheweebsstable.midnightignite.me',
    configured: false,
    hasPassword: false
  },
  torrentioSeeded: false,
  onboardingCompleted: false
}

export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends Array<infer U>
    ? Array<U>
    : T[K] extends Record<string, unknown>
      ? DeepPartial<T[K]>
      : T[K]
}

export type SecretKey =
  | 'debrid:alldebrid'
  | 'tmdb:apiKey'
  | 'trakt:clientSecret'
  | 'trakt:accessToken'
  | 'trakt:refreshToken'
  | 'aiostreams:encryptedPassword'
  | 'aiostreams:password'
  | 'aiostreams:uuid'
  | 'trakt:tokenExpiresAt'

export interface SecretStatus {
  exists: boolean
  masked: string | null
}

export interface SkipSegment {
  startSec: number
  endSec: number
}

export interface SkipSegments {
  intro?: SkipSegment
  recap?: SkipSegment
  credits?: SkipSegment
}

export interface MediaTrack {
  id: number
  type: 'audio' | 'sub' | 'video'
  lang?: string
  title?: string
  codec?: string
  channels?: number
  external?: boolean
  externalFilename?: string
  default?: boolean
  forced?: boolean
}

export interface Chapter {
  title: string
  timeSec: number
}

export type PlayerStatus =
  | 'idle'
  | 'loading'
  | 'playing'
  | 'paused'
  | 'buffering'
  | 'ended'
  | 'error'

export interface PlayerState {
  status: PlayerStatus
  positionSec: number
  durationSec: number
  paused: boolean
  volume: number
  muted: boolean
  audioTracks: MediaTrack[]
  subTracks: MediaTrack[]
  selectedAid: number | null
  selectedSid: number | null
  subDelay: number
  hdrActive: boolean
  bufferingPct: number
  chapters: Chapter[]
  error?: string
  bufferedSec?: number
  fullscreen?: boolean
  hdrEnabled?: boolean
  fileLoaded?: boolean
  sessionSeq?: number
}

export interface PlayRequest {
  localFile?: boolean
  metaId: string
  type: MediaType
  videoId: string
  title: string
  episode?: Episode
  stream: StreamCandidate
  startAtSec?: number
}

export type PlayerCommand =
  | { type: 'togglePause' }
  | { type: 'setPause'; paused: boolean }
  | { type: 'seek'; positionSec: number }
  | { type: 'seekRelative'; deltaSec: number }
  | { type: 'setVolume'; volume: number }
  | { type: 'setMuted'; muted: boolean }
  | { type: 'setAudioTrack'; aid: number | null }
  | { type: 'setSubTrack'; sid: number | null }
  | { type: 'addExternalSub'; url: string; title?: string; lang?: string }
  | { type: 'setSubDelay'; delaySec: number }
  | { type: 'adjustSubDelay'; deltaSec: number }
  | { type: 'setSubStyle'; style: Partial<SubStyle> }
  | { type: 'setHdr'; enabled: boolean }
  | { type: 'toggleFullscreen' }
  | { type: 'setFullscreen'; enabled: boolean }

export interface DebridVerifyResult {
  ok: boolean
  username?: string
  isPremium?: boolean
  premiumUntil?: number
  error?: string
}

export interface TraktDeviceCode {
  deviceCode: string
  userCode: string
  verificationUrl: string
  expiresIn: number
  interval: number
}

export interface TraktPollResult {
  status: 'pending' | 'authorized' | 'expired' | 'denied'
  username?: string
}

export interface AioImportResult {
  importedKeys: string[]
}

/** A cast member matched by the search query (typo-tolerant), with the titles they appear in. */
export interface PersonMatch {
  id: string
  name: string
  photo?: string
  /** 0..1 similarity between the typed query and the person's name (1 = exact). */
  similarity: number
  department?: string
  popularity?: number
  movies: MetaPreview[]
  series: MetaPreview[]
}

export interface SearchResults {
  movies: MetaPreview[]
  series: MetaPreview[]
  /** Names of providers whose search failed (results may be incomplete). */
  failedProviders?: string[]
  /** Actors/actresses whose name matches the query (also with typos), best match first. */
  people?: PersonMatch[]
}

export interface OpenDirectoryOptions {
  title?: string
  defaultPath?: string
}

export interface DownloadedFile {
  filePath: string
  filename: string
  title: string
  sizeBytes: number
  modifiedAt: number
}

export type DownloadStatus = 'queued' | 'resolving' | 'downloading' | 'completed' | 'error' | 'cancelled'
export interface DownloadItem {
  id: string
  title: string
  episodeLabel?: string
  addonName: string
  filename: string
  status: DownloadStatus
  downloadedBytes: number
  totalBytes?: number
  speedBytesPerSec?: number
  filePath?: string
  error?: string
  videoId?: string
  /** Stable identity of the chosen source; never contains URL or headers. */
  sourceKey?: string
  createdAt: number
}
export function streamSourceKey(stream: Pick<StreamCandidate, 'addonName' | 'filename' | 'title' | 'sizeBytes'>, videoId?: string): string {
  return `${videoId ?? ''}|${stream.addonName.trim().toLowerCase()}|${(stream.filename ?? stream.title).trim().toLowerCase()}|${stream.sizeBytes ?? ''}`
}
export interface DownloadQueueState { defaultDir: string; items: DownloadItem[] }
export interface DownloadEnqueueRequest { title: string; episodeLabel?: string; metaId?: string; videoId?: string; stream: StreamCandidate }
export interface DownloadBulkEpisode { videoId: string; title: string; episodeLabel: string }
export interface DownloadBulkRequest { metaId: string; referenceStream: StreamCandidate; firstEpisodeStream?: StreamCandidate; episodes: DownloadBulkEpisode[] }

export interface OpenFileOptions {
  title?: string
  defaultPath?: string
  filters?: Array<{ name: string; extensions: string[] }>
}
