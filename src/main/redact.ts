import type { SecretKey } from '@shared/types'
import type { AddonRegistryService } from './services'

export const MASK = '***'
export type Redact = <T>(value: T) => T

const SECRET_KEYS: SecretKey[] = ['debrid:alldebrid', 'tmdb:apiKey', 'trakt:clientSecret', 'trakt:accessToken', 'trakt:refreshToken', 'aiostreams:uuid', 'aiostreams:password', 'aiostreams:encryptedPassword']
const MIN_LENGTH = 6

/** Builds a deep string sanitizer: every occurrence of any secret (raw or URI-encoded) becomes '***'. */
export function redactWith(secrets: Iterable<string>): Redact {
  const needles = new Set<string>()
  for (const secret of secrets) {
    if (typeof secret !== 'string' || secret.length < MIN_LENGTH) continue
    needles.add(secret)
    needles.add(encodeURIComponent(secret))
  }
  // Longest first so a base URL wins over a key embedded in it.
  const ordered = [...needles].sort((a, b) => b.length - a.length)
  const text = (value: string): string => ordered.reduce((out, needle) => out.split(needle).join(MASK), value)
  const walk = (value: unknown): unknown => {
    if (typeof value === 'string') return text(value)
    if (Array.isArray(value)) return value.map(walk)
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v)]))
    return value
  }
  return ((value: unknown) => ordered.length ? walk(value) : value) as Redact
}

export function manifestSecrets(manifestUrl: string): string[] {
  if (!manifestUrl) return []
  const base = manifestUrl.replace(/\/manifest\.json(?:[?#].*)?$/i, '')
  // Unconfigured public addons (no path before /manifest.json) hold no secret: masking their
  // origin would only break logos and links served from the same host.
  let path = ''
  try { path = new URL(base).pathname } catch { return [manifestUrl, base] }
  if (path === '' || path === '/') return []
  return [manifestUrl, base]
}

export interface Redactor {
  /** Snapshot sanitizer for the secrets configured right now (installed manifest URLs, keys, AIOStreams credentials). */
  current(): Promise<Redact>
}

export function createRedactor(deps: { registry: Pick<AddonRegistryService, 'list'>; secrets: { get(key: SecretKey): string | null } }): Redactor {
  return {
    async current() {
      const secrets: string[] = SECRET_KEYS.flatMap((key) => deps.secrets.get(key) ?? [])
      for (const addon of await deps.registry.list().catch(() => [])) secrets.push(...manifestSecrets(addon.manifestUrl))
      return redactWith(secrets)
    }
  }
}
