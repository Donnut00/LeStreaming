import { EventEmitter } from 'node:events'
import { expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS, type PlayRequest } from '@shared/types'

const h = vi.hoisted(() => ({ windows: [] as Array<{ dead?: boolean }>, pipe: null as unknown }))

vi.mock('./windows', () => ({
  createPlayerWindows: () => {
    const w: Record<string, unknown> & { dead?: boolean } = {
      overlayWin: { isDestroyed: () => false, webContents: { isDestroyed: () => false, send: () => {} } },
      playerWin: { getNativeWindowHandle: () => Buffer.alloc(8), isDestroyed: () => false },
      isFullscreen: () => false,
      destroy: () => { w.dead = true }
    }
    h.windows.push(w)
    return w
  }
}))
vi.mock('./mpvIpc', async () => {
  const { EventEmitter: Emitter } = await import('node:events')
  return {
    MpvIpcClient: class extends Emitter {
      constructor() { super(); h.pipe = this }
      async connect(): Promise<void> {}
      isConnected(): boolean { return true }
      async observeProperty(): Promise<void> {}
      async setProperty(): Promise<void> {}
      async command(): Promise<void> {}
      close(): void {}
    }
  }
})
vi.mock('./mpvProcess', async (importActual) => {
  const { EventEmitter: Emitter } = await import('node:events')
  return { ...(await importActual<object>()), MpvProcess: class extends Emitter { start(): void {} isRunning(): boolean { return true } kill(): void {} } }
})

import { createPlayerSessionManager } from './session'

it('close() during the previous file save does not resurrect a loading state (N03)', async () => {
  let release!: () => void
  let started!: () => void
  const entered = new Promise<void>((resolve) => { started = resolve })
  const gate = new Promise<void>((resolve) => { release = resolve })
  const settingsStore = { get: () => DEFAULT_SETTINGS, update: () => DEFAULT_SETTINGS, flush: async () => {} } as never
  const session = createPlayerSessionManager({
    settingsStore, library: { saveProgress: async () => { started(); await gate } } as never, trakt: { scrobble: async () => {} } as never,
    getMainWindow: () => null, emit: () => {}
  })
  const request: PlayRequest = { metaId: 'tt1', videoId: 'tt1', type: 'movie', title: 'Fixture', stream: { addonName: 'x', title: 'x', url: 'https://fixture.invalid/media', resolution: '720p', hdr: null, remux: false, cached: true, languages: [] } }
  await session.open(request)
  const pipe = h.pipe as EventEmitter
  pipe.emit('file-loaded')
  pipe.emit('property-change', { name: 'duration', data: 100 })
  pipe.emit('property-change', { name: 'time-pos', data: 20 })
  const swap = session.open({ ...request, videoId: 'tt2' })
  await entered
  const close = session.close()
  release()
  await Promise.all([swap, close])
  expect(h.windows[0].dead).toBe(true)
  expect(session.getState().status).toBe('idle')
  expect(session.getSession()).toBeNull()
})

it('does not save position 0 on close when duration arrived without a confirmed time-pos (audit#1)', async () => {
  const saveProgress = vi.fn(async () => {})
  const settingsStore = { get: () => DEFAULT_SETTINGS, update: () => DEFAULT_SETTINGS, flush: async () => {} } as never
  const session = createPlayerSessionManager({
    settingsStore,
    library: { saveProgress } as never,
    trakt: { scrobble: async () => {} } as never,
    getMainWindow: () => null,
    emit: () => {}
  })
  const request: PlayRequest = {
    metaId: 'tt1',
    videoId: 'tt1',
    type: 'movie',
    title: 'Fixture',
    startAtSec: 1800,
    stream: { addonName: 'x', title: 'x', url: 'https://fixture.invalid/media', resolution: '720p', hdr: null, remux: false, cached: true, languages: [] }
  }
  await session.open(request)
  const pipe = h.pipe as EventEmitter
  pipe.emit('file-loaded')
  pipe.emit('property-change', { name: 'duration', data: 5400 })
  pipe.emit('property-change', { name: 'time-pos', data: 0 })
  await session.close()
  expect(saveProgress).not.toHaveBeenCalled()
})
