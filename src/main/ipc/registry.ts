import type { IpcMain, WebContents } from 'electron'
import {
  ipcChannel,
  LE_API_METHODS,
  type LeApi,
  type LeApiMethod,
  type LeEventName,
  type LeEvents
} from '@shared/ipc'

export type LeApiHandlers = { [K in LeApiMethod]: LeApi[K] }
export type PartialLeApiHandlers = Partial<LeApiHandlers>

export function createStubHandlers(): LeApiHandlers {
  const stubs = {} as Record<LeApiMethod, (...args: unknown[]) => Promise<unknown>>
  for (const method of LE_API_METHODS) {
    stubs[method] = async () => {
      throw new Error(`Non ancora implementato: ${method}`)
    }
  }
  return stubs as unknown as LeApiHandlers
}

export function mergeHandlers(...modules: PartialLeApiHandlers[]): LeApiHandlers {
  const merged = { ...createStubHandlers() } as Record<string, unknown>
  for (const mod of modules) {
    for (const [key, fn] of Object.entries(mod)) {
      if (typeof fn === 'function') {
        merged[key] = fn
      }
    }
  }
  return merged as unknown as LeApiHandlers
}

export function registerIpcHandlers(
  ipcMain: Pick<IpcMain, 'handle'>,
  handlers: LeApiHandlers,
  /** Scrubs configured secrets from error messages before they cross to the renderer. */
  redactor?: { current(): Promise<<T>(value: T) => T> }
): void {
  for (const method of LE_API_METHODS) {
    const fn = handlers[method] as (...args: unknown[]) => Promise<unknown>
    ipcMain.handle(ipcChannel(method), async (_event, ...args: unknown[]) => {
      try { return await fn(...args) } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        const clean = redactor ? (await redactor.current().catch(() => null))?.(message) ?? message : message
        throw clean === message && error instanceof Error ? error : new Error(clean)
      }
    })
  }
}

export function sendIpcEvent<E extends LeEventName>(
  target: Pick<WebContents, 'send' | 'isDestroyed'> | null | undefined,
  event: E,
  payload: LeEvents[E]
): void {
  if (target && !target.isDestroyed()) {
    target.send(event, payload)
  }
}
