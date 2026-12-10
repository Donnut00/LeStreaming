import type { InstalledAddon } from '@shared/types'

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
