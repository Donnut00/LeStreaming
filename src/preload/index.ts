import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import {
  ipcChannel,
  LE_API_METHODS,
  LE_EVENT_NAMES,
  type LeApiMethod,
  type LeEventName,
  type LeEvents,
  type WindowApi
} from '@shared/ipc'

const allowedEvents = new Set<string>(LE_EVENT_NAMES)

function buildWindowApi(): WindowApi {
  const api: Record<string, unknown> = {}

  for (const method of LE_API_METHODS) {
    const channel = ipcChannel(method as LeApiMethod)
    api[method] = (...args: unknown[]) => ipcRenderer.invoke(channel, ...args)
  }

  api.on = <E extends LeEventName>(event: E, cb: (payload: LeEvents[E]) => void): (() => void) => {
    if (!allowedEvents.has(event)) {
      throw new Error(`Evento IPC non consentito: ${String(event)}`)
    }
    const listener = (_ipcEvent: IpcRendererEvent, payload: LeEvents[E]): void => {
      cb(payload)
    }
    ipcRenderer.on(event, listener)
    return () => {
      ipcRenderer.removeListener(event, listener)
    }
  }

  return api as unknown as WindowApi
}

contextBridge.exposeInMainWorld('api', buildWindowApi())
