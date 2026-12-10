import type { AioStreamsState, InstalledAddon } from '@shared/types'

export type AddonConfigPage = 'torrentio' | 'aiostreams' | 'tmdb' | 'trakt' | 'opensubtitles'

/** Which in-app configuration page (if any) belongs to an addon. */
export function configPageFor(addon: Pick<InstalledAddon, 'id' | 'manifest'>): AddonConfigPage | null {
  const hay = `${addon.id} ${addon.manifest?.id ?? ''} ${addon.manifest?.name ?? ''}`.toLowerCase()
  if (hay.includes('torrentio')) return 'torrentio'
  if (hay.includes('aiostreams')) return 'aiostreams'
  if (hay.includes('opensubtitles')) return 'opensubtitles'
  if (hay.includes('tmdb') || hay.includes('themoviedb')) return 'tmdb'
  if (hay.includes('trakt')) return 'trakt'
  return null
}

/** Moves an addon one step and returns the new ordered id list (or null when impossible). */
export function reorderedAddonIds(ids: string[], id: string, dir: 'up' | 'down'): string[] | null {
  const i = ids.indexOf(id)
  const j = dir === 'up' ? i - 1 : i + 1
  if (i < 0 || j < 0 || j >= ids.length) return null
  const next = [...ids]
  ;[next[i], next[j]] = [next[j], next[i]]
  return next
}

/** Returns only the hostname of an addon/instance URL (never path, query, or embedded tokens). */
export function safeHost(url: string | undefined): string | null {
  const raw = url?.trim()
  if (!raw) return null
  try {
    const normalized = raw.replace(/^stremio:\/\//i, 'https://')
    const parsed = new URL(normalized)
    return parsed.hostname || null
  } catch {
    return null
  }
}

/** Redacts full http(s)/stremio URLs in error messages down to their host so secrets never leak. */
export function redactUrls(text: string): string {
  return text.replace(/(?:https?|stremio):\/\/[^\s'")]+/gi, (match) => {
    const trail = match.match(/[:,.;]+$/)?.[0] ?? ''
    const clean = trail ? match.slice(0, -trail.length) : match
    return `${safeHost(clean) ?? '[link]'}${trail}`
  })
}

/** AIOStreams is usable only when the main process has an account and its password. */
export function isAioStreamsConfigured(state: AioStreamsState): boolean {
  return state.configured && state.hasPassword
}

/** True when an addon install error indicates the addon is already installed. */
export function isAlreadyInstalledError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : ''
  return /gi[àa]\s+installat|already\s+installed/i.test(msg)
}
