import path from 'node:path'
import { EventEmitter } from 'node:events'
import { beforeEach, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS, type PlayRequest } from '@shared/types'

const h = vi.hoisted(() => ({
  pipe: null as unknown, props: {} as Record<string, unknown>, cmds: [] as unknown[][],
  start: vi.fn(), kill: vi.fn(),
  onDrop: null as null | (() => Promise<void>)
}))

class FakeWindow extends EventEmitter {
  webContents = Object.assign(new EventEmitter(), { isDestroyed: () => this.destroyed })
  destroyed = false
  fullscreen = false
  isDestroyed = () => this.destroyed
  isFullScreen = () => this.fullscreen
  getNativeWindowHandle = () => Buffer.from([42, 0, 0, 0])
  setFullScreen(value: boolean): void {
    this.fullscreen = value
    this.emit(value ? 'enter-full-screen' : 'leave-full-screen')
  }
  nativeClose(): void {
    this.destroyed = true
    this.emit('closed')
  }
}
vi.mock('./mpvIpc', async () => {
  const { EventEmitter: Emitter } = await import('node:events')
  return {
    MpvIpcClient: class extends Emitter {
      constructor() { super(); h.pipe = this }
      async connect(): Promise<void> {}
      isConnected(): boolean { return true }
      async observeProperty(): Promise<void> {}
      async setProperty(n: string, v: unknown): Promise<void> { h.cmds.push(['set_property', n, v]) }
      async getProperty<T = unknown>(name: string): Promise<T> { h.cmds.push(['get_property', name]); if (h.props[name] instanceof Error) throw h.props[name]; return h.props[name] as T }
      async command(c: unknown[]): Promise<void> { h.cmds.push(c); if (c[0] === 'drop-buffers') await h.onDrop?.() }
      close(): void {}
    }
  }
})
vi.mock('./mpvProcess', async (importActual) => {
  const { EventEmitter: Emitter } = await import('node:events')
  return {
    ...(await importActual<object>()),
    MpvProcess: class extends Emitter {
      start = h.start
      kill = h.kill
      isRunning(): boolean { return true }
    }
  }
})

import { createPlayerSessionManager } from './session'

beforeEach(() => { h.onDrop = null })

it('close() during the previous file save does not resurrect a loading state (N03)', async () => {
  let release!: () => void
  let started!: () => void
  const entered = new Promise<void>((resolve) => { started = resolve })
  const gate = new Promise<void>((resolve) => { release = resolve })
  const settingsStore = { get: () => DEFAULT_SETTINGS, update: () => DEFAULT_SETTINGS, flush: async () => {} } as never
  const session = createPlayerSessionManager({
    settingsStore, library: { saveProgress: async () => { started(); await gate } } as never, trakt: { scrobble: async () => {} } as never,
    getMainWindow: () => new FakeWindow() as never, emit: () => {}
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
    getMainWindow: () => new FakeWindow() as never,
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

it('reconciles state out of loading after IPC reconnect when file is already playing (audit#16)', async () => {
  h.props = {}
  const settingsStore = { get: () => DEFAULT_SETTINGS, update: () => DEFAULT_SETTINGS, flush: async () => {} } as never
  const session = createPlayerSessionManager({
    settingsStore,
    library: { saveProgress: async () => {} } as never,
    trakt: { scrobble: async () => {} } as never,
    getMainWindow: () => new FakeWindow() as never,
    emit: () => {}
  })
  const request: PlayRequest = {
    metaId: 'tt1',
    videoId: 'tt1',
    type: 'movie',
    title: 'Fixture',
    stream: { addonName: 'x', title: 'x', url: 'https://fixture.invalid/media', resolution: '720p', hdr: null, remux: false, cached: true, languages: [] }
  }
  await session.open(request)
  expect(session.getState().status).toBe('loading')
  const firstPipe = h.pipe as EventEmitter
  h.props = {
    path: request.stream.url,
    filename: 'media',
    'time-pos': 12,
    duration: 100,
    pause: false,
    'paused-for-cache': false,
    'eof-reached': false,
    'idle-active': false
  }
  firstPipe.emit('close')
  await vi.waitFor(() => {
    expect(session.getState().fileLoaded).toBe(true)
    expect(session.getState().status).toBe('playing')
  })
  expect(session.getState().positionSec).toBe(12)
  expect(session.getState().durationSec).toBe(100)
  await session.close()
})

const seekReq: PlayRequest = { metaId: 'tt1', videoId: 'tt1', type: 'movie', title: 'Fixture', stream: { addonName: 'x', title: 'x', url: 'https://fixture.invalid/media', resolution: '2160p', hdr: null, remux: true, cached: true, languages: [] } }
const openSession = async () => {
  const settingsStore = { get: () => DEFAULT_SETTINGS, update: () => DEFAULT_SETTINGS, flush: async () => {} } as never
  const session = createPlayerSessionManager({ settingsStore, library: { saveProgress: async () => {} } as never, trakt: { scrobble: async () => {} } as never, getMainWindow: () => new FakeWindow() as never, emit: () => {} })
  await session.open(seekReq)
  return session
}

it('drops buffers then seeks in place after switching to an embedded subtitle or audio track, not when turning subtitles off', async () => {
  const session = await openSession()
  h.props['time-pos'] = 4833.4
  h.cmds.length = 0
  await session.command({ type: 'setSubTrack', sid: 7 })
  await session.command({ type: 'setAudioTrack', aid: 2 })
  await session.command({ type: 'setSubTrack', sid: null })
  expect(h.cmds).toEqual([
    ['set_property', 'sid', 7], ['get_property', 'time-pos'], ['drop-buffers'], ['seek', 4833.4, 'absolute+exact'],
    ['set_property', 'aid', 2], ['get_property', 'time-pos'], ['drop-buffers'], ['seek', 4833.4, 'absolute+exact'],
    ['set_property', 'sid', 'no']
  ])
  h.props['time-pos'] = undefined
  h.cmds.length = 0
  await session.command({ type: 'setSubTrack', sid: 3 })
  expect(h.cmds).toEqual([['set_property', 'sid', 3], ['get_property', 'time-pos']])
  await session.close()
})

it('still seeks when drop-buffers rejects', async () => {
  const session = await openSession()
  h.props['time-pos'] = 5
  h.onDrop = async () => { throw new Error('unsupported') }
  h.cmds.length = 0
  await session.command({ type: 'setAudioTrack', aid: 2 })
  expect(h.cmds).toEqual([['set_property', 'aid', 2], ['get_property', 'time-pos'], ['drop-buffers'], ['seek', 5, 'absolute+exact']])
  await session.close()
})

it('skips the stale reload seek when the user seeks during drop-buffers', async () => {
  const session = await openSession()
  h.props['time-pos'] = 5
  let release!: () => void
  h.onDrop = () => new Promise<void>((r) => { release = r })
  h.cmds.length = 0
  const pending = session.command({ type: 'setAudioTrack', aid: 2 })
  await vi.waitFor(() => expect(h.cmds).toContainEqual(['drop-buffers']))
  await session.command({ type: 'seek', positionSec: 99 })
  release()
  await pending
  expect(h.cmds).toEqual([['set_property', 'aid', 2], ['get_property', 'time-pos'], ['drop-buffers'], ['seek', 99, 'absolute']])
  await session.close()
})

it('does not reload for aid null, a non-finite time-pos or a failing time-pos read', async () => {
  const session = await openSession()
  h.props['time-pos'] = 5
  h.cmds.length = 0
  await session.command({ type: 'setAudioTrack', aid: null })
  expect(h.cmds).toEqual([['set_property', 'aid', 'no']])
  for (const bad of [NaN, new Error('boom')]) {
    h.props['time-pos'] = bad
    h.cmds.length = 0
    await session.command({ type: 'setAudioTrack', aid: 2 })
    expect(h.cmds).toEqual([['set_property', 'aid', 2], ['get_property', 'time-pos']])
  }
  await session.close()
})

it('skips drop-buffers and seek for an external subtitle but not for an embedded one', async () => {
  const session = await openSession()
  ;(h.pipe as EventEmitter).emit('property-change', { name: 'track-list', data: [
    { id: 1, type: 'sub', external: false },
    { id: 2, type: 'sub', external: true, 'external-filename': 'https://subs.example/en.srt' }
  ] })
  h.props['time-pos'] = 10
  h.cmds.length = 0
  await session.command({ type: 'setSubTrack', sid: 2 })
  expect(h.cmds).toEqual([['set_property', 'sid', 2]])
  h.cmds.length = 0
  await session.command({ type: 'setSubTrack', sid: 1 })
  expect(h.cmds).toEqual([['set_property', 'sid', 1], ['get_property', 'time-pos'], ['drop-buffers'], ['seek', 10, 'absolute+exact']])
  await session.close()
})

const playbackRequest: PlayRequest = {
  metaId: 'tt1', videoId: 'tt1', type: 'movie', title: 'Fixture',
  stream: { addonName: 'x', title: 'x', url: 'https://fixture.invalid/media', resolution: '720p', hdr: null, remux: false, cached: true, languages: [] }
}

const localRequest: PlayRequest = {
  ...playbackRequest, localFile: true,
  stream: { ...playbackRequest.stream, url: path.resolve('downloads', 'movie.mkv') }
}

it('plays local files with embedded tracks without library or Trakt calls', async () => {
  const saveProgress = vi.fn(async () => {})
  const scrobble = vi.fn(async () => {})
  h.cmds.length = 0
  h.props = { 'track-list': [{ id: 2, type: 'audio' }, { id: 3, type: 'sub' }], aid: 2, sid: 3, 'time-pos': 12 }
  const session = createPlayerSessionManager({
    settingsStore: { get: () => DEFAULT_SETTINGS } as never, library: { saveProgress } as never,
    trakt: { scrobble } as never, getMainWindow: () => new FakeWindow() as never, emit: () => {}
  })
  await session.open(localRequest)
  expect(h.cmds).toContainEqual(['loadfile', localRequest.stream.url, 'replace'])
  expect(h.cmds).toContainEqual(['set_property', 'http-header-fields', []])
  const pipe = h.pipe as EventEmitter
  pipe.emit('file-loaded')
  await vi.waitFor(() => expect(session.getState()).toMatchObject({ audioTracks: [expect.objectContaining({ id: 2 })], subTracks: [expect.objectContaining({ id: 3 })], selectedAid: 2, selectedSid: 3 }))
  pipe.emit('property-change', { name: 'duration', data: 100 })
  pipe.emit('property-change', { name: 'time-pos', data: 12 })
  await session.command({ type: 'setAudioTrack', aid: 2 })
  await session.command({ type: 'setSubTrack', sid: 3 })
  expect(h.cmds).toContainEqual(['set_property', 'aid', 2])
  expect(h.cmds).toContainEqual(['set_property', 'sid', 3])
  await session.close()
  expect(saveProgress).not.toHaveBeenCalled()
  expect(scrobble).not.toHaveBeenCalled()
})

it('ignores addExternalSub for local files', async () => {
  h.props = {}
  const session = createPlayerSessionManager({
    settingsStore: { get: () => DEFAULT_SETTINGS } as never, library: {} as never,
    trakt: {} as never, getMainWindow: () => new FakeWindow() as never, emit: () => {}
  })
  await session.open(localRequest)
  h.cmds.length = 0
  await session.command({ type: 'addExternalSub', url: 'https://example.invalid/s.srt' })
  expect(h.cmds.some((c) => c[0] === 'sub-add')).toBe(false)
  await session.close()
})

it('reconciles local paths after reconnect and rejects unmarked paths', async () => {
  h.props = {}
  const session = createPlayerSessionManager({
    settingsStore: { get: () => DEFAULT_SETTINGS } as never, library: {} as never,
    trakt: {} as never, getMainWindow: () => new FakeWindow() as never, emit: () => {}
  })
  await expect(session.open({ ...localRequest, localFile: false })).rejects.toThrow('Indirizzo del flusso non valido')
  await session.open(localRequest)
  h.props = { path: path.dirname(localRequest.stream.url) + path.sep + '.' + path.sep + path.basename(localRequest.stream.url), 'time-pos': 12, duration: 100, pause: false, 'idle-active': false }
  ;(h.pipe as EventEmitter).emit('close')
  await vi.waitFor(() => expect(session.getState()).toMatchObject({ fileLoaded: true, status: 'playing' }))
  await session.close()
})

it('embeds on the main HWND, follows native fullscreen and leaves the window open on stop', async () => {
  const host = new FakeWindow()
  const emit = vi.fn()
  const session = createPlayerSessionManager({
    settingsStore: { get: () => DEFAULT_SETTINGS } as never,
    library: {} as never,
    trakt: { scrobble: async () => {} } as never,
    getMainWindow: () => host as never,
    emit
  })
  await session.open(playbackRequest)
  expect(h.start).toHaveBeenLastCalledWith(DEFAULT_SETTINGS, '42', expect.any(String))
  expect(emit).toHaveBeenLastCalledWith('player:state', expect.objectContaining({ status: 'loading' }))
  await session.command({ type: 'toggleFullscreen' })
  expect(host.isFullScreen()).toBe(true)
  expect(session.getState().fullscreen).toBe(true)
  host.setFullScreen(false)
  expect(session.getState().fullscreen).toBe(false)
  await session.command({ type: 'setFullscreen', enabled: true })
  await session.close()
  expect(host.isFullScreen()).toBe(false)
  expect(host.isDestroyed()).toBe(false)
  expect(host.listenerCount('closed')).toBe(0)
  expect(host.webContents.listenerCount('render-process-gone')).toBe(0)
  expect(emit).toHaveBeenLastCalledWith('player:state', expect.objectContaining({ status: 'idle' }))
})

it('kills mpv immediately and saves confirmed progress when the main window closes', async () => {
  const host = new FakeWindow()
  const saveProgress = vi.fn(async () => {})
  const session = createPlayerSessionManager({
    settingsStore: { get: () => DEFAULT_SETTINGS } as never,
    library: { saveProgress } as never,
    trakt: { scrobble: async () => {} } as never,
    getMainWindow: () => host as never,
    emit: () => {}
  })
  h.kill.mockClear()
  await session.open(playbackRequest)
  const pipe = h.pipe as EventEmitter
  pipe.emit('file-loaded')
  pipe.emit('property-change', { name: 'duration', data: 100 })
  pipe.emit('property-change', { name: 'time-pos', data: 22 })
  host.nativeClose()
  expect(h.kill).toHaveBeenCalledTimes(1)
  expect(session.getSession()).toBeNull()
  await session.close()
  expect(saveProgress).toHaveBeenCalledTimes(1)
  expect(saveProgress).toHaveBeenCalledWith(expect.objectContaining({
    progress: expect.objectContaining({ positionSec: 22, durationSec: 100 })
  }))
})

it('setAudioTrack/setSubTrack update selectedAid/selectedSid immediately without a property-change from mpv', async () => {
  const session = await openSession()
  h.props['time-pos'] = undefined
  await session.command({ type: 'setAudioTrack', aid: 4 })
  await session.command({ type: 'setSubTrack', sid: 6 })
  expect(session.getState()).toMatchObject({ selectedAid: 4, selectedSid: 6 })
  await session.close()
})

it('file-loaded syncs aid/sid from mpv, but a slow sync is discarded after a newer setAudioTrack', async () => {
  h.props = {}
  let session = await openSession()
  h.props = { 'track-list': [], aid: 1, sid: 2 }
  ;(h.pipe as EventEmitter).emit('file-loaded')
  await vi.waitFor(() => expect(session.getState()).toMatchObject({ selectedAid: 1, selectedSid: 2 }))
  await session.close()

  session = await openSession()
  let release!: (v: number) => void
  h.props = { 'track-list': [], aid: new Promise<number>((r) => { release = r }), sid: 2 }
  ;(h.pipe as EventEmitter).emit('file-loaded')
  await session.command({ type: 'setAudioTrack', aid: 3 })
  release(1)
  await new Promise((r) => setTimeout(r, 0))
  expect(session.getState().selectedAid).toBe(3)
  await session.close()
  h.props = {}
})
