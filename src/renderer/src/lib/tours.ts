import { it } from '@shared/i18n/it'

export interface TourStep {
  target: string
  text: string
}

export const TOURS: Record<string, readonly TourStep[]> = {
  home: it.tour.home,
  detail: it.tour.detail,
  library: it.tour.library,
  settings: it.tour.settings
}

/** Which tour belongs to a route. */
export function tourForPath(pathname: string): string | null {
  if (pathname === '/') return 'home'
  if (pathname.startsWith('/detail')) return 'detail'
  if (pathname.startsWith('/library')) return 'library'
  if (pathname.startsWith('/settings')) return 'settings'
  return null
}
