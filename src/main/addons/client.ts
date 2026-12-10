import type { AddonClientService, AddonResource } from '../services'
import type { StremioManifest } from '@shared/types'
import { CINEMETA_URL } from './manifests'

export function manifestUrl(input: string): URL {
  try {
    const url = new URL(input.trim().replace(/^stremio:\/\//i, 'https://'))
    if (url.protocol === 'https:' && !url.username && !url.password && url.pathname.endsWith('/manifest.json')) {
      url.hash = ''
      return url
    }
  } catch { /* Do not propagate an error containing the input. */ }
  throw new Error('Indirizzo del componente aggiuntivo non valido')
}

export function resourceUrl(input: string, resource: AddonResource, type: string, id: string, extra?: Record<string, string | number>): string {
  const url = manifestUrl(input)
  const segment = Object.entries(extra ?? {}).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&')
  const encodeId = (value: string): string => encodeURIComponent(value).replace(/%3A/g, ':')
  if (type === '.' || type === '..' || id === '.' || id === '..') throw new Error('Identificatore non valido')
  url.pathname = `${url.pathname.slice(0, -'/manifest.json'.length)}/${resource}/${encodeId(type)}/${encodeId(id)}${segment ? `/${segment}` : ''}.json`
  return url.href
}

export type FetchJsonTransport = (url: string, init?: RequestInit) => Promise<Response>

export async function fetchJson<T>(request: FetchJsonTransport, url: string, name: string, timeoutMs = 15_000, headers?: Record<string, string>, redirect: RequestRedirect = 'error'): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await request(url, { signal: controller.signal, headers, redirect, credentials: 'omit', referrerPolicy: 'no-referrer' })
    if (!response.ok) throw new Error()
    return await response.json() as T
  } catch {
    throw new Error(`${name}: richiesta non riuscita`)
  } finally {
    clearTimeout(timer)
  }
}

export function createAddonClient(request: FetchJsonTransport = fetch): AddonClientService & {
  fetchManifest(url: string, name?: string): Promise<StremioManifest>
} {
  return {
    async fetchResource<T>(addon: Parameters<AddonClientService['fetchResource']>[0], resource: AddonResource, type: string, id: string, extra?: Record<string, string | number>, timeoutMs?: number): Promise<T> {
      let url: string
      try {
        url = resourceUrl(addon.manifestUrl, resource, type, id, extra)
      } catch {
        throw new Error(`${addon.manifest.name}: richiesta non riuscita`)
      }
      // The uncredentialed default Cinemeta catalog is redirected to its catalog CDN.
      const redirect = resource === 'catalog' && addon.manifestUrl === CINEMETA_URL ? 'follow' : 'error'
      return fetchJson<T>(request, url, addon.manifest.name, timeoutMs, undefined, redirect)
    },
    async fetchManifest(input, name = 'Componente aggiuntivo') {
      const manifest = await fetchJson<StremioManifest>(request, manifestUrl(input).href, name)
      if (!manifest || typeof manifest.id !== 'string' || !manifest.id || typeof manifest.name !== 'string' || !manifest.name || typeof manifest.version !== 'string' || !Array.isArray(manifest.types) || !Array.isArray(manifest.resources) || !Array.isArray(manifest.catalogs)) {
        throw new Error(`${name}: descrizione non valida`)
      }
      return manifest
    }
  }
}
