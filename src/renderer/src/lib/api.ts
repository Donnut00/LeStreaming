import type { WindowApi } from '@shared/ipc'

export const isWeb = typeof window !== 'undefined' && !window.api

export function api(): WindowApi {
  return window.api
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
  const host = window.api as WindowApi & { openExternal?: (u: string) => Promise<void> }
  if (typeof host.openExternal === 'function') {
    void host.openExternal(url)
    return
  }
  window.open(url, '_blank', 'noopener,noreferrer')
}
