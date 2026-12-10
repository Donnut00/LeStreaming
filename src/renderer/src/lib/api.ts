import type { WindowApi } from '@shared/ipc'

/** Additive LeApi methods added by other work packages (may be missing on older builds). */
export interface ExtraApi {
  addonsRefreshDebrid?: () => Promise<void>
  addonsFindAioStreamsExport?: () => Promise<string | null>
  openExternal?: (url: string) => Promise<void>
}

export type FullApi = WindowApi & ExtraApi

export function api(): FullApi {
  return window.api as FullApi
}

export function errorMessage(e: unknown, fallback = 'Qualcosa non ha funzionato. Riprova tra poco.'): string {
  if (e instanceof Error && e.message) {
    const m = e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
    if (m.includes('Non ancora implementato')) return 'Questa funzione non è ancora disponibile.'
    return m
  }
  return fallback
}

/** Open a link in the system browser (window.open is routed by the main process). */
export function openExternal(url: string): void {
  const extra = window.api as FullApi
  if (extra.openExternal) {
    void extra.openExternal(url)
    return
  }
  window.open(url, '_blank', 'noopener,noreferrer')
}
