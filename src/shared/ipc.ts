import type {
  AioImportResult,
  AioStreamsState,
  CatalogPage,
  CatalogRow,
  ContinueWatchingItem,
  DebridVerifyResult,
  DeepPartial,
  DownloadBulkRequest,
  DownloadEnqueueRequest,
  DownloadItem,
  DownloadedFile,
  DownloadQueueState,
  OpenDirectoryOptions,
  HistoryItem,
  InstalledAddon,
  LibraryStatus,
  MediaType,
  MetaDetail,
  MetaPreview,
  OpenFileOptions,
  PlayerCommand,
  PlayerState,
  PlayRequest,
  Progress,
  Rating,
  SearchResults,
  SetRatingInput,
  SecretKey,
  SecretStatus,
  Settings,
  SkipSegments,
  Stats,
  StreamCandidate,
  SubtitleCandidate,
  TorrentioConfig,
  TraktDeviceCode,
  TraktPollResult,
  Watched,
  WatchLaterItem
} from './types'
import type { AccountActionResult, AuthState, FirstLoginChoice, LoginInput, LoginResult, LogoutResult } from './account'
import type { SecretMasked, SyncStatus } from './sync'

/**
 * Complete typed invoke-style IPC API between renderer and main process.
 * Every method returns a Promise and is exposed on window.api via contextBridge.
 */
export interface LeApi {
  // --- Settings (WP0) ---
  /** Owner: WP0. Load current persisted settings merged with defaults. */
  settingsGet(): Promise<Settings>
  /** Owner: WP0. Deep-merge a partial settings update and persist. */
  settingsUpdate(patch: DeepPartial<Settings>): Promise<Settings>

  // --- Secrets (WP0) ---
  /** Owner: WP0. Encrypt and store a secret value in safeStorage. */
  secretsSet(key: SecretKey, value: string): Promise<SecretStatus>
  /** Owner: WP0. Check if a secret exists and return a masked preview (never plaintext). */
  secretsHas(key: SecretKey): Promise<SecretStatus>
  /** Owner: WP0. Delete a stored secret. */
  secretsClear(key: SecretKey): Promise<void>

  // --- Addons registry & configuration (WP1 / WP2) ---
  /** Owner: WP1. List installed addons ordered by priority. */
  addonsList(): Promise<InstalledAddon[]>
  /** Owner: WP1. Install a Stremio addon from manifest URL or stremio:// link. */
  addonsInstall(url: string): Promise<InstalledAddon>
  /** Owner: WP1. Uninstall an addon by id. */
  addonsUninstall(addonId: string): Promise<void>
  /** Owner: WP1. Enable or disable an installed addon. */
  addonsToggle(addonId: string, enabled: boolean): Promise<InstalledAddon>
  /** Owner: WP1. Reorder installed addons by ordered list of addon ids. */
  addonsReorder(orderedIds: string[]): Promise<InstalledAddon[]>
  /** Owner: WP1. Get non-secret configuration snapshot for an addon. */
  addonsGetConfig(addonId: string): Promise<Record<string, unknown>>
  /** Owner: WP2. Build Torrentio manifest URL from settings + debrid key and save addon. */
  addonsSaveTorrentioConfig(config: TorrentioConfig): Promise<InstalledAddon>
  /** Owner: WP2. Open official torrentio.strem.fun/configure window and capture manifest URL. */
  addonsOpenTorrentioConfigurator(): Promise<InstalledAddon | null>
  /** Owner: WP2. Provision an AIOStreams instance from an exported JSON config file. */
  addonsProvisionAioStreams(jsonPath: string): Promise<AioStreamsState>
  /** Owner: WP2. Import TMDB/Trakt API keys from an AIOMetadata export file into secrets. */
  addonsImportKeysFromAioMetadata(filePath: string): Promise<AioImportResult>
  /** Owner: WP2. Verify the stored (or provided) AllDebrid API key. */
  addonsVerifyDebrid(apiKey?: string): Promise<DebridVerifyResult>
  /** Owner: WP2. Sync configured addons with the stored AllDebrid key. */
  addonsRefreshDebrid(): Promise<void>
  /** Owner: WP2. Find the newest AIOStreams export in Downloads. */
  addonsFindAioStreamsExport(): Promise<string | null>

  // --- Trakt device auth (WP2) ---
  /** Owner: WP2. Start Trakt OAuth device code login flow. */
  traktDeviceLoginStart(): Promise<TraktDeviceCode>
  /** Owner: WP2. Poll Trakt device code authorization status. */
  traktDeviceLoginPoll(deviceCode: string): Promise<TraktPollResult>
  /** Owner: WP2. Clear stored Trakt tokens and disconnect account. */
  traktDeviceLoginLogout(): Promise<void>

  // --- Catalogs, meta, search (WP1) ---
  /** Owner: WP1. List available catalog rows across all enabled addons. */
  catalogsListRows(): Promise<CatalogRow[]>
  /** Owner: WP1. Load a page of items for a catalog row at the given skip offset. */
  catalogsLoadPage(rowKey: string, skip: number, genre?: string): Promise<CatalogPage>
  /** Owner: WP1. Fetch aggregated metadata detail (TMDB > Cinemeta > addon). */
  metaGet(type: MediaType, id: string): Promise<MetaDetail>
  /** Owner: WP1. Search across all enabled searchable catalogs, grouped by movies/series. */
  search(query: string): Promise<SearchResults>

  // --- Streams, subtitles, skip intro (WP2) ---
  /** Owner: WP2. Query all stream addons in parallel; emits 'streams:partial' progressively. */
  /** `requestId` (optional) is echoed in every `streams:partial` event of this search so callers can ignore stale searches. */
  streamsFind(type: MediaType, videoId: string, requestId?: string): Promise<StreamCandidate[]>
  /** Owner: WP2. Find external subtitles for a video using hints or OSHash. */
  subtitlesFind(params: {
    type: MediaType
    videoId: string
    streamUrl?: string
    /** Request headers the stream requires (proxyHeaders.request); forwarded to the OSHash probe. */
    streamHeaders?: Record<string, string>
    videoHash?: string
    videoSize?: number
    filename?: string
  }): Promise<SubtitleCandidate[]>
  /** Owner: WP2. Fetch skip segments (intro/recap/credits) from TheIntroDB/IntroDB. */
  skipIntroGet(params: {
    imdbId?: string
    tmdbId?: number
    season?: number
    episode?: number
    durationSec?: number
  }): Promise<SkipSegments>

  // --- Library (WP1) ---
  /** Owner: WP1. Get continue-watching items (in-progress + next unwatched episode). */
  libraryGetContinueWatching(): Promise<ContinueWatchingItem[]>
  /** Owner: WP1. Get ordered watch-later list. */
  libraryGetWatchLater(): Promise<WatchLaterItem[]>
  /** Owner: WP1. Add a title to the watch-later list. */
  libraryAddWatchLater(item: MetaPreview): Promise<WatchLaterItem[]>
  /** Owner: WP1. Remove a title from the watch-later list by meta id. */
  libraryRemoveWatchLater(metaId: string): Promise<WatchLaterItem[]>
  /** Owner: WP1. Persist a new ordering for watch-later items. */
  libraryReorderWatchLater(orderedIds: string[]): Promise<WatchLaterItem[]>
  /** Owner: WP1. Mark a movie or episode videoId as watched. */
  libraryMarkWatched(metaId: string, videoId: string): Promise<void>
  /** Owner: WP1. Remove watched status from a videoId. */
  libraryMarkUnwatched(metaId: string, videoId: string): Promise<void>
  /** Owner: WP1. Mark all episodes of a season as watched. */
  libraryMarkSeasonWatched(metaId: string, season: number, videoIds: string[]): Promise<void>
  /** Owner: WP1. Get all watched entries for a given metaId. */
  libraryGetWatchedForMeta(metaId: string): Promise<Watched[]>
  /** Owner: WP1. Get watch history ordered newest first. */
  libraryGetHistory(): Promise<HistoryItem[]>
  /** Owner: WP1. Get aggregated watch statistics. */
  libraryGetStats(): Promise<Stats>
  /** Owner: WP1. All saved progress entries for a meta (per-episode progress bars). */
  libraryGetProgressForMeta(metaId: string): Promise<Progress[]>
  /** Owner: WP1. Ratings of one title: its title rating plus its episode ratings. */
  libraryGetRatings(metaId: string): Promise<Rating[]>
  /** Owner: WP1. All title (movie/series) ratings, newest first, for the library. */
  libraryGetTitleRatings(): Promise<Rating[]>
  /** Owner: WP1. Set or remove (score: null) a title or episode rating; emits 'library:changed'. */
  librarySetRating(input: SetRatingInput): Promise<Rating | null>
  /** Owner: WP1. Batch-resolve library status for title ids across id aliases. */
  libraryGetStatus(ids: string[]): Promise<Record<string, LibraryStatus>>

  // --- Player (WP3) ---
  /** Owner: WP3. Open the mpv player window and start playback for a PlayRequest. */
  playerOpen(request: PlayRequest): Promise<void>
  /** Owner: WP3. Send a playback command to the active mpv session. */
  playerCommand(command: PlayerCommand): Promise<void>
  /** Owner: WP3. Close the active player session and windows. */
  playerClose(): Promise<void>
  /** Owner: WP3. Current session (used by the overlay route at mount), or null. */
  playerGetSession(): Promise<PlayRequest | null>

  // --- Account & sync (accounts-web). Desktop: main process talks to the server; web: same calls over HTTP. ---
  /** Current login state (desktop: restored from the safeStorage session even when offline). */
  authGetState(): Promise<AuthState>
  /** Log in against the server. Desktop stores a revocable session token with safeStorage. */
  authLogin(input: LoginInput): Promise<LoginResult>
  /** Desktop only, after the first login on a PC that has local data. */
  authFirstLoginChoice(choice: FirstLoginChoice): Promise<void>
  /** Invalidate the session on the server and wipe the local copy. Refuses when changes are pending unless force. */
  authLogout(force?: boolean): Promise<LogoutResult>
  /** Online only (never queued): upload the profile picture; the server crops/resizes it. */
  accountSetAvatar(bytes: Uint8Array, mime: string): Promise<AccountActionResult>
  accountRemoveAvatar(): Promise<AccountActionResult>
  /** Online only (never queued). Other sessions of the account are signed out by the server. */
  accountChangePassword(current: string, next: string, confirm: string): Promise<AccountActionResult>
  /** Discreet online/offline/pending indicator. */
  syncGetStatus(): Promise<SyncStatus>
  /** Try to sync now (also runs periodically with backoff, at startup and on resume). */
  syncNow(): Promise<SyncStatus>
  /** Masked secrets as stored on the account (never plain). */
  secretsListMasked(): Promise<SecretMasked[]>
  /** Same as addonsProvisionAioStreams but with the parsed JSON (web upload; no file path). */
  addonsProvisionAioStreamsJson(config: unknown): Promise<AioStreamsState>
  /** Same as addonsImportKeysFromAioMetadata but with the parsed JSON. */
  addonsImportKeysFromAioMetadataJson(config: unknown): Promise<AioImportResult>

  // --- Dialogs (WP0) ---
  /** Owner: WP0. Open a native OS file picker and return the selected file path or null. */
  dialogsOpenFile(options?: OpenFileOptions): Promise<string | null>
  dialogsOpenDirectory(options?: OpenDirectoryOptions): Promise<string | null>
  downloadsListFiles(): Promise<DownloadedFile[]>
  downloadsPlayFile(filePath: string): Promise<void>
  downloadsDeleteFile(filePath: string): Promise<void>
  downloadsGetState(): Promise<DownloadQueueState>
  downloadsEnqueue(request: DownloadEnqueueRequest): Promise<DownloadItem>
  downloadsEnqueueBulk(request: DownloadBulkRequest): Promise<DownloadItem[]>
  downloadsCancel(id: string): Promise<void>
  downloadsClearFinished(): Promise<void>
  downloadsOpenFolder(filePath?: string): Promise<void>
}

export type LeApiMethod = keyof LeApi

export const LE_API_METHODS: readonly LeApiMethod[] = [
  'settingsGet',
  'settingsUpdate',
  'secretsSet',
  'secretsHas',
  'secretsClear',
  'addonsList',
  'addonsInstall',
  'addonsUninstall',
  'addonsToggle',
  'addonsReorder',
  'addonsGetConfig',
  'addonsSaveTorrentioConfig',
  'addonsOpenTorrentioConfigurator',
  'addonsProvisionAioStreams',
  'addonsImportKeysFromAioMetadata',
  'addonsVerifyDebrid',
  'addonsRefreshDebrid',
  'addonsFindAioStreamsExport',
  'traktDeviceLoginStart',
  'traktDeviceLoginPoll',
  'traktDeviceLoginLogout',
  'catalogsListRows',
  'catalogsLoadPage',
  'metaGet',
  'search',
  'streamsFind',
  'subtitlesFind',
  'skipIntroGet',
  'libraryGetContinueWatching',
  'libraryGetWatchLater',
  'libraryAddWatchLater',
  'libraryRemoveWatchLater',
  'libraryReorderWatchLater',
  'libraryMarkWatched',
  'libraryMarkUnwatched',
  'libraryMarkSeasonWatched',
  'libraryGetWatchedForMeta',
  'libraryGetHistory',
  'libraryGetStats',
  'libraryGetProgressForMeta',
  'libraryGetRatings',
  'libraryGetTitleRatings',
  'librarySetRating',
  'libraryGetStatus',
  'playerOpen',
  'playerCommand',
  'playerClose',
  'playerGetSession',
  'authGetState',
  'authLogin',
  'authFirstLoginChoice',
  'authLogout',
  'accountSetAvatar',
  'accountRemoveAvatar',
  'accountChangePassword',
  'syncGetStatus',
  'syncNow',
  'secretsListMasked',
  'addonsProvisionAioStreamsJson',
  'addonsImportKeysFromAioMetadataJson',
  'dialogsOpenFile',
  'dialogsOpenDirectory',
  'downloadsListFiles',
  'downloadsPlayFile',
  'downloadsDeleteFile',
  'downloadsGetState',
  'downloadsEnqueue',
  'downloadsEnqueueBulk',
  'downloadsCancel',
  'downloadsClearFinished',
  'downloadsOpenFolder'
] as const

export function ipcChannel(method: LeApiMethod): string {
  return `le:${method}`
}

export interface StreamsPartialEvent {
  videoId: string
  /** Echo of the `requestId` passed to streamsFind (absent when the caller sent none). */
  requestId?: string
  addonName: string
  streams: StreamCandidate[]
  done: boolean
}

export interface PlayerEndedEvent {
  metaId: string
  videoId: string
  reason: 'eof' | 'stop' | 'error'
  positionSec: number
  durationSec: number
}

export interface LeEvents {
  'downloads:state': DownloadQueueState
  /** Owner: WP2. Progressive stream results as each addon finishes. */
  'streams:partial': StreamsPartialEvent
  /** Owner: WP3. Periodic/event-driven player state snapshots. */
  'player:state': PlayerState
  /** Owner: WP3. Emitted when playback ends or closes. */
  'player:ended': PlayerEndedEvent
  /** Owner: WP1. Library data changed (progress/watched/watch-later): renderer refetches. */
  'library:changed': { metaId?: string }
  /** Owner: WP1/WP2. Installed addons or their configuration changed. */
  'addons:changed': Record<string, never>
  /** accounts-web: login state changed (login, logout, session revoked by admin). */
  'auth:changed': AuthState
  /** accounts-web: sync indicator changed. */
  'sync:status': SyncStatus
  /** accounts-web: records pulled from the server changed settings (renderer reloads settings). */
  'settings:changed': Record<string, never>
}

export type LeEventName = keyof LeEvents

export const LE_EVENT_NAMES: readonly LeEventName[] = [
  'streams:partial',
  'player:state',
  'player:ended',
  'library:changed',
  'addons:changed',
  'auth:changed',
  'sync:status',
  'settings:changed',
  'downloads:state'
] as const

export interface WindowApi extends LeApi {
  on<E extends LeEventName>(event: E, cb: (payload: LeEvents[E]) => void): () => void
}
