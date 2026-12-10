/**
 * Internal main-process service contracts shared between work packages.
 * Each package implements its own interface in its own folder and consumes the
 * others only through these interfaces (injected in src/main/index.ts), so the
 * packages can be developed in parallel without importing each other's files.
 */
import type {
  Episode,
  InstalledAddon,
  MediaType,
  MetaDetail,
  MetaPreview,
  PlayRequest,
  Progress,
  Settings
} from '@shared/types'

export type AddonResource = 'catalog' | 'meta' | 'stream' | 'subtitles'

/** Owner: WP1 (src/main/addons/registry.ts). Persists addons.json in userData. */
export interface AddonRegistryService {
  list(): Promise<InstalledAddon[]>
  /** Enabled addons (ordered) that declare `resource` for `type` and whose idPrefixes match `id` (when given). */
  listFor(resource: AddonResource, type?: MediaType, id?: string): Promise<InstalledAddon[]>
  /**
   * Fetch the manifest at `url` (https:// or stremio://) and insert it, or replace the
   * existing entry with the same manifest.id (or `replaceId`), keeping its order/enabled flag.
   */
  installFromUrl(url: string, opts?: { replaceId?: string; kind?: InstalledAddon['kind'] }): Promise<InstalledAddon>
  remove(addonId: string): Promise<void>
}

/** Owner: WP1 (src/main/addons/client.ts). Stremio addon HTTP protocol client. */
export interface AddonClientService {
  /**
   * GET {base}/{resource}/{type}/{id}[/{extra}].json with timeout; extra serialised as a
   * path segment (k=v&k2=v2, values URI-encoded). Never logs the base URL (may hold secrets).
   */
  fetchResource<T>(
    addon: InstalledAddon,
    resource: AddonResource,
    type: string,
    id: string,
    extra?: Record<string, string | number>,
    timeoutMs?: number
  ): Promise<T>
}

/** Owner: WP1 (src/main/meta/). */
export interface MetaService {
  get(type: MediaType, id: string): Promise<MetaDetail>
  /** Resolve any internal id ('tt…' or 'tmdb:<type>:<n>') to an IMDb id, or null. */
  resolveImdbId(type: MediaType, id: string): Promise<string | null>
  /** Resolve to a TMDB numeric id when possible (needed by intro DBs). */
  resolveTmdbId(type: MediaType, id: string): Promise<number | null>
}

/** Owner: WP1 (src/main/library/). Called by the player (WP3). */
export interface LibraryService {
  /** Upsert progress; auto-marks watched at >= 90 % (WP1 rule). Emits 'library:changed'. */
  saveProgress(entry: {
    progress: Progress
    meta: MetaPreview
    episode?: Episode
  }): Promise<void>
  markWatched(metaId: string, videoId: string, meta?: MetaPreview, episode?: Episode): Promise<void>
  getProgress(videoId: string): Promise<Progress | null>
}

/** Owner: WP2 (src/main/trakt/). No-op when not logged in. Called by the player (WP3). */
export interface TraktScrobbleService {
  scrobble(action: 'start' | 'pause' | 'stop', request: PlayRequest, progressPct: number): Promise<void>
}

/** Read-only settings access for services (implemented by store/settings.ts). */
export interface SettingsReader {
  get(): Settings
}
