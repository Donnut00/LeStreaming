import { describe, expect, it } from 'vitest'
import { ipcChannel, LE_API_METHODS } from '@shared/ipc'
import { mergeHandlers, registerIpcHandlers } from './registry'

describe('IPC registry', () => {
  it('registers every LeApi method and throws stub error for unimplemented methods', async () => {
    const registered = new Map<string, (_e: unknown, ...args: unknown[]) => Promise<unknown>>()
    const fakeIpcMain = {
      handle: (channel: string, listener: (_e: unknown, ...args: unknown[]) => Promise<unknown>) => {
        registered.set(channel, listener)
      }
    }

    const handlers = mergeHandlers({
      addonsList: async () => []
    })
    registerIpcHandlers(fakeIpcMain as never, handlers)

    expect(registered.size).toBe(LE_API_METHODS.length)
    const listResult = await registered.get(ipcChannel('addonsList'))!(null)
    expect(listResult).toEqual([])

    await expect(registered.get(ipcChannel('playerClose'))!(null)).rejects.toThrow(
      'Non ancora implementato: playerClose'
    )
  })
})
