import path from 'node:path'
import type { BrowserWindow } from 'electron'
import type { LeEventName, LeEvents, PlayerEndedEvent } from '@shared/ipc'
import type {
  MetaPreview,
  PlayerCommand,
  PlayerState,
  PlayRequest,
  Progress
} from '@shared/types'
import type { LibraryService, TraktScrobbleService } from '@core/services'
import type { SettingsStore } from '@core/store/settings'
import { createDebouncer, createSerialQueue, withTimeout } from './async'
import { MpvIpcClient, type MpvEndFileEvent, type MpvPropertyChangeEvent } from './mpvIpc'
import {
  buildSubStyleProps,
  isHttpUrl,
  MpvProcess,
  readWindowHwnd,
  redactSensitive,
  type MpvCrashEvent
} from './mpvProcess'
import {
  createInitialPlayerState,
  reduceEndFile,
  reduceFileLoaded,
  reduceMpvProperty
} from './stateReducer'

const OBSERVED_PROPERTIES: readonly string[] = [
  'time-pos',
  'duration',
  'pause',
  'eof-reached',
  'volume',
  'mute',
  'track-list',
  'aid',
  'sid',
  'sub-delay',
  'chapter-list',
  'paused-for-cache',
  'cache-buffering-state',
  'demuxer-cache-time',
  'video-params',
  'video-target-params'
]

const THROTTLED_PROPS = new Set<string>([
  'time-pos',
  'demuxer-cache-time',
  'cache-buffering-state'
])

const STATE_PUSH_MIN_INTERVAL_MS = 250
const PROGRESS_SAVE_INTERVAL_MS = 10_000
const FINALIZE_TIMEOUT_MS = 3000
const PREFS_DEBOUNCE_MS = 500
const IPC_RECONNECT_ATTEMPTS = 2

export interface PlayerSessionDeps {
  settingsStore: SettingsStore
  library: LibraryService
  trakt: TraktScrobbleService
  getMainWindow: () => BrowserWindow | null
  emit: <E extends LeEventName>(event: E, payload: LeEvents[E]) => void
}

export interface PlayerSessionManager {
  open(request: PlayRequest): Promise<void>
  command(command: PlayerCommand): Promise<void>
  close(): Promise<void>
  /** Synchronously kill the mpv process (safety net for app exit). */
  killNow(): void
  getSession(): PlayRequest | null
  getState(): PlayerState
}

function isAllowedMediaSource(req: PlayRequest): boolean {
  const url = req.stream?.url
  return req.localFile === true
    ? typeof url === 'string' && url.length > 0 && !url.includes('\0') && path.isAbsolute(url)
    : isHttpUrl(url)
}

function isSameMediaPath(mpvPath: string, req: PlayRequest): boolean {
  if (!req.localFile) return mpvPath === req.stream.url
  const actual = path.resolve(mpvPath)
  const expected = path.resolve(req.stream.url)
  return process.platform === 'win32' ? actual.toLowerCase() === expected.toLowerCase() : actual === expected
}

function deriveMetaPreview(req: PlayRequest): MetaPreview {
  return {
    id: req.metaId,
    type: req.type,
    name: req.title,
    poster: req.episode?.thumbnail
  }
}

function calcProgressPct(positionSec: number, durationSec: number): number {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return 0
  return Math.max(0, Math.min(100, (positionSec / durationSec) * 100))
}

function formatHeaderFields(headers?: Record<string, string>): string[] {
  if (!headers) return []
  return Object.entries(headers)
    .filter(([k, v]) => k.trim().length > 0 && v !== undefined)
    .map(([k, v]) => `${k}: ${v}`)
}

function log(...parts: unknown[]): void {
  console.warn(
    '[player]',
    ...parts.map((p) => (typeof p === 'string' ? redactSensitive(p) : p))
  )
}

export function createPlayerSessionManager(deps: PlayerSessionDeps): PlayerSessionManager {
  let pipeCounter = 0
  let sessionSeq = 0
  let trackSyncSeq = 0 // invalidates in-flight syncActiveTracks reads after any newer track change
  let seekSeq = 0
  let closeEpoch = 0
  let currentRequest: PlayRequest | null = null
  let playbackWindow: BrowserWindow | null = null
  let initialFullscreen = false
  let mpvProcess: MpvProcess | null = null
  let mpvIpc: MpvIpcClient | null = null
  let currentPipePath: string | null = null
  let state: PlayerState = createInitialPlayerState({
    volume: deps.settingsStore.get().player.volume,
    subDelay: deps.settingsStore.get().defaultSubDelay,
    hdrEnabled: true // HDR output is automatic (mpv target-colorspace-hint=auto)
  })
  let lastVideoGamma: string | null = null
  let lastTargetGamma: string | null = null
  let progressTimer: ReturnType<typeof setInterval> | null = null
  let throttleTimer: ReturnType<typeof setTimeout> | null = null
  let lastStateEmitAt = 0
  let closing = false
  let closePromise: Promise<void> | null = null
  let endedEmittedForSeq = -1
  let eofHandledForSeq = -1
  let stoppedForSeq = -1
  let traktStartedForSeq = -1
  let positionConfirmed = false
  let pendingPrefs: { volume?: number; muted?: boolean } = {}

  const serial = createSerialQueue()

  const prefsDebouncer = createDebouncer(() => {
    const prefs = pendingPrefs
    pendingPrefs = {}
    if (prefs.volume === undefined && prefs.muted === undefined) return
    try {
      deps.settingsStore.update({ player: prefs })
    } catch {
      // Never break playback on settings persistence errors
    }
  }, PREFS_DEBOUNCE_MS)

  const emitStateNow = (): void => {
    if (throttleTimer) {
      clearTimeout(throttleTimer)
      throttleTimer = null
    }
    lastStateEmitAt = Date.now()
    deps.emit('player:state', state)
  }

  const syncFullscreen = (): void => {
    if (!playbackWindow || playbackWindow.isDestroyed()) return
    const fullscreen = playbackWindow.isFullScreen()
    if (fullscreen === state.fullscreen) return
    state = { ...state, fullscreen }
    emitStateNow()
  }

  const scheduleStateEmit = (immediate: boolean): void => {
    if (immediate) {
      emitStateNow()
      return
    }
    const elapsed = Date.now() - lastStateEmitAt
    if (elapsed >= STATE_PUSH_MIN_INTERVAL_MS) {
      emitStateNow()
      return
    }
    if (!throttleTimer) {
      throttleTimer = setTimeout(() => {
        throttleTimer = null
        emitStateNow()
      }, STATE_PUSH_MIN_INTERVAL_MS - elapsed)
    }
  }

  const emitEndedOnce = (
    reason: PlayerEndedEvent['reason'],
    req: PlayRequest | null,
    snap: PlayerState = state
  ): void => {
    if (!req || endedEmittedForSeq === sessionSeq) return
    endedEmittedForSeq = sessionSeq
    deps.emit('player:ended', {
      metaId: req.metaId,
      videoId: req.videoId,
      reason,
      positionSec: snap.positionSec,
      durationSec: snap.durationSec
    })
  }

  const confirmPositionIfValid = (pos: unknown): void => {
    if (positionConfirmed || !state.fileLoaded) return
    if (typeof pos !== 'number' || !Number.isFinite(pos) || pos < 0) return
    const startAt = currentRequest?.startAtSec
    if (typeof startAt === 'number' && Number.isFinite(startAt) && startAt > 0 && pos === 0) return
    positionConfirmed = true
  }

  const saveProgress = async (
    req: PlayRequest | null,
    snap: PlayerState = state,
    confirmed: boolean = positionConfirmed
  ): Promise<void> => {
    if (!req || req.localFile || !confirmed) return
    if (snap.durationSec <= 0 && snap.positionSec <= 0) return
    const progress: Progress = {
      videoId: req.videoId,
      metaId: req.metaId,
      type: req.type,
      positionSec: Math.max(0, snap.positionSec),
      durationSec: Math.max(0, snap.durationSec),
      updatedAt: Date.now()
    }
    try {
      await deps.library.saveProgress({
        progress,
        meta: deriveMetaPreview(req),
        episode: req.episode
      })
    } catch {
      // Never break playback on library persistence errors
    }
  }

  const scrobble = async (
    action: 'start' | 'pause' | 'stop',
    req: PlayRequest | null,
    overridePct?: number,
    snap: PlayerState = state
  ): Promise<void> => {
    if (!req || req.localFile) return
    if (action === 'stop') {
      // Trakt must see a single stop per played file (EOF, then close).
      if (stoppedForSeq === sessionSeq) return
      stoppedForSeq = sessionSeq
    }
    const pct = overridePct ?? calcProgressPct(snap.positionSec, snap.durationSec)
    try {
      await deps.trakt.scrobble(action, req, pct)
    } catch {
      // Never break playback on Trakt network errors
    }
  }

  const stopProgressTimer = (): void => {
    if (progressTimer) {
      clearInterval(progressTimer)
      progressTimer = null
    }
  }

  const startProgressTimer = (): void => {
    stopProgressTimer()
    progressTimer = setInterval(() => {
      if (currentRequest && state.fileLoaded && !closing) {
        void saveProgress(currentRequest)
      }
    }, PROGRESS_SAVE_INTERVAL_MS)
  }

  const cleanupMpv = (): void => {
    if (mpvIpc) {
      mpvIpc.removeAllListeners()
      mpvIpc.close()
      mpvIpc = null
    }
    if (mpvProcess) {
      mpvProcess.removeAllListeners()
      mpvProcess.kill()
      mpvProcess = null
    }
  }

  const attachIpcListeners = (ipc: MpvIpcClient): void => {
    ipc.on('property-change', (ev: MpvPropertyChangeEvent) => {
      if (closing) return
      const prevPaused = state.paused
      if (ev.name === 'video-params') {
        const gamma =
          ev.data && typeof ev.data === 'object' ? (ev.data as { gamma?: unknown }).gamma : null
        lastVideoGamma = typeof gamma === 'string' ? gamma : null
      } else if (ev.name === 'video-target-params') {
        const gamma =
          ev.data && typeof ev.data === 'object' ? (ev.data as { gamma?: unknown }).gamma : null
        lastTargetGamma = typeof gamma === 'string' ? gamma : null
      }
      const hdrEnabled = true
      state = reduceMpvProperty(state, ev.name, ev.data, {
        hdrEnabled,
        lastVideoGamma,
        lastTargetGamma
      })
      if (ev.name === 'time-pos') confirmPositionIfValid(ev.data)
      const isThrottled = THROTTLED_PROPS.has(ev.name)
      scheduleStateEmit(!isThrottled)

      if (ev.name === 'eof-reached' && ev.data === true && state.status === 'ended') {
        handleEndOfFile()
        return
      }

      if (ev.name === 'pause' && typeof ev.data === 'boolean' && ev.data !== prevPaused && state.fileLoaded) {
        if (state.status === 'ended') return
        if (ev.data) {
          void saveProgress(currentRequest)
          void scrobble('pause', currentRequest)
        } else {
          void scrobble('start', currentRequest)
        }
      }
    })

    ipc.on('file-loaded', () => {
      if (closing) return
      state = reduceFileLoaded(state)
      emitStateNow()
      void syncActiveTracks(ipc, sessionSeq)
      if (traktStartedForSeq !== sessionSeq) {
        traktStartedForSeq = sessionSeq
        void scrobble('start', currentRequest)
      }
    })

    ipc.on('playback-restart', () => {
      if (closing) return
      if (state.status === 'buffering' || state.status === 'loading') {
        state = {
          ...state,
          fileLoaded: true,
          status: state.paused ? 'paused' : 'playing'
        }
      }
      emitStateNow()
    })

    // With --keep-open=yes mpv does NOT emit end-file at EOF (see eof-reached above);
    // end-file only matters here for load/playback errors.
    ipc.on('end-file', (ev: MpvEndFileEvent) => {
      if (closing) return
      if (ev.reason === 'error') {
        if (ev.fileError) log('end-file error:', ev.fileError)
        state = reduceEndFile(
          state,
          'error',
          "Impossibile riprodurre questo flusso. Riprova o scegli un'altra fonte."
        )
        emitStateNow()
        emitEndedOnce('error', currentRequest)
      }
    })

    ipc.on('error', (err: Error) => {
      log('ipc error:', err.message)
    })

    ipc.on('close', () => {
      if (closing || mpvIpc !== ipc) return
      if (!mpvProcess?.isRunning()) return // process death is reported via 'crash'
      void reconnectIpc()
    })
  }

  // After loadfile replace mpv may not re-emit aid/sid: pull the real selection.
  const syncActiveTracks = async (ipc: MpvIpcClient, seq: number): Promise<void> => {
    const tSeq = ++trackSyncSeq
    const names = ['track-list', 'aid', 'sid'] as const
    const values = await Promise.all(names.map((n) => ipc.getProperty(n).catch(() => undefined)))
    if (closing || sessionSeq !== seq || trackSyncSeq !== tSeq || mpvIpc !== ipc) return
    const ctx = { hdrEnabled: true, lastVideoGamma, lastTargetGamma }
    names.forEach((n, i) => {
      if (values[i] !== undefined) state = reduceMpvProperty(state, n, values[i], ctx)
    })
    emitStateNow()
  }

  const observeAll = async (ipc: MpvIpcClient): Promise<void> => {
    const results = await Promise.allSettled(
      OBSERVED_PROPERTIES.map((prop, index) => ipc.observeProperty(index + 1, prop))
    )
    results.forEach((r, i) => {
      if (r.status === 'rejected') log('observe_property failed:', OBSERVED_PROPERTIES[i])
    })
  }

  const reconcileAfterReconnect = async (
    ipc: MpvIpcClient,
    seq: number,
    req: PlayRequest | null
  ): Promise<void> => {
    const propNames = [
      'path',
      'time-pos',
      'duration',
      'pause',
      'paused-for-cache',
      'eof-reached',
      'idle-active'
    ] as const
    const settled = await Promise.allSettled(propNames.map((p) => ipc.getProperty(p)))
    if (closing || mpvIpc !== ipc || seq !== sessionSeq || !req) return

    const values = Object.fromEntries(
      propNames.map((name, i) => [name, settled[i].status === 'fulfilled' ? settled[i].value : undefined])
    ) as Record<(typeof propNames)[number], unknown>

    const hasPath = typeof values.path === 'string' && values.path.length > 0
    const sameFile = values['idle-active'] !== true && hasPath && isSameMediaPath(values.path as string, req)

    if (sameFile && !state.fileLoaded) {
      state = reduceFileLoaded(state)
      if (traktStartedForSeq !== sessionSeq) {
        traktStartedForSeq = sessionSeq
        void scrobble('start', currentRequest)
      }
    }

    const ctx = { hdrEnabled: true, lastVideoGamma, lastTargetGamma }
    for (const name of ['duration', 'time-pos', 'pause', 'paused-for-cache', 'eof-reached'] as const) {
      if (values[name] !== undefined) {
        state = reduceMpvProperty(state, name, values[name], ctx)
      }
    }
    confirmPositionIfValid(values['time-pos'])
    emitStateNow()
    if (values['eof-reached'] === true && state.status === 'ended') {
      handleEndOfFile()
    }
  }

  const reconnectIpc = async (): Promise<void> => {
    const pipe = currentPipePath
    const proc = mpvProcess
    const seq = sessionSeq
    const req = currentRequest
    if (!pipe || !proc) return
    for (let attempt = 1; attempt <= IPC_RECONNECT_ATTEMPTS; attempt++) {
      if (closing || mpvProcess !== proc || !proc.isRunning()) return
      const ipc = new MpvIpcClient()
      try {
        attachIpcListeners(ipc)
        await ipc.connect(pipe, { timeoutMs: 2000, retryDelayMs: 80 })
        if (closing || mpvProcess !== proc) {
          ipc.removeAllListeners()
          ipc.close()
          return
        }
        mpvIpc = ipc
        await observeAll(ipc)
        await reconcileAfterReconnect(ipc, seq, req)
        log('ipc reconnected (attempt', attempt, ')')
        return
      } catch (err) {
        ipc.removeAllListeners()
        ipc.close()
        log('ipc reconnect failed:', err instanceof Error ? err.message : String(err))
      }
    }
    if (closing || mpvProcess !== proc) return
    state = { ...state, status: 'error', error: 'Connessione con il lettore persa. Riprova.' }
    emitStateNow()
    emitEndedOnce('error', currentRequest)
  }

  const handleEndOfFile = (): void => {
    if (eofHandledForSeq === sessionSeq) return
    eofHandledForSeq = sessionSeq
    const req = currentRequest
    const snap: PlayerState = {
      ...state,
      positionSec: Math.max(state.positionSec, state.durationSec)
    }
    void withTimeout(saveProgress(req, snap, true), FINALIZE_TIMEOUT_MS)
    void scrobble('stop', req, 100, snap)
    emitEndedOnce('eof', req, snap)
  }

  const spawnAndConnectMpv = async (host: BrowserWindow): Promise<void> => {
    cleanupMpv()
    const settings = deps.settingsStore.get()
    const hwnd = readWindowHwnd(host.getNativeWindowHandle())
    const pipePath = String.raw`\\.\pipe\lestreaming-mpv-${process.pid}-${++pipeCounter}`
    currentPipePath = pipePath

    const proc = new MpvProcess()
    mpvProcess = proc

    proc.on('crash', (ev: MpvCrashEvent) => {
      if (closing) return
      if (ev.detail) log('mpv crashed:', ev.detail)
      state = { ...state, status: 'error', error: ev.message }
      emitStateNow()
      emitEndedOnce('error', currentRequest)
    })

    proc.start(settings, hwnd, pipePath)

    const ipc = new MpvIpcClient()
    mpvIpc = ipc
    attachIpcListeners(ipc)

    await ipc.connect(pipePath, { timeoutMs: 5000, retryDelayMs: 80 })
    await observeAll(ipc)
  }

  const loadRequestIntoMpv = async (req: PlayRequest): Promise<void> => {
    const ipc = mpvIpc
    if (!ipc || !ipc.isConnected()) {
      throw new Error('Lettore video non connesso')
    }
    if (!isAllowedMediaSource(req)) {
      throw new Error('Indirizzo del flusso non valido')
    }
    // Headers go through set_property as a native array (no comma-splitting of values);
    // an empty array resets headers left over from the previous file.
    await ipc.setProperty('http-header-fields', formatHeaderFields(req.stream.proxyHeaders?.request))

    // mpv keeps sub-delay across files: reset it so the UI (default delay) matches mpv.
    const defaultDelay = deps.settingsStore.get().defaultSubDelay
    await ipc
      .setProperty('sub-delay', Number.isFinite(defaultDelay) ? defaultDelay : 0)
      .catch(() => {})

    if (typeof req.startAtSec === 'number' && Number.isFinite(req.startAtSec) && req.startAtSec > 0) {
      await ipc.command([
        'loadfile',
        req.stream.url,
        'replace',
        -1,
        { start: String(Math.floor(req.startAtSec)) }
      ])
    } else {
      await ipc.command(['loadfile', req.stream.url, 'replace'])
    }
    await ipc.setProperty('pause', false)
  }

  /**
   * Closing is split in a synchronous part (kill mpv, tear down windows, reset state: the
   * audio stops immediately) and an async part that persists progress / scrobbles with a timeout.
   */
  const close = (): Promise<void> => {
    if (closePromise) return closePromise
    closing = true
    closeEpoch += 1
    stopProgressTimer()
    if (throttleTimer) {
      clearTimeout(throttleTimer)
      throttleTimer = null
    }
    prefsDebouncer.flush()

    const reqToFinalize = currentRequest
    const snapshot = state
    const wasPositionConfirmed = positionConfirmed
    positionConfirmed = false
    cleanupMpv()
    emitEndedOnce('stop', reqToFinalize, snapshot)

    const host = playbackWindow
    playbackWindow = null
    if (host && !host.isDestroyed()) {
      host.removeListener('closed', onHostClosed)
      host.removeListener('enter-full-screen', syncFullscreen)
      host.removeListener('leave-full-screen', syncFullscreen)
      if (!host.webContents.isDestroyed()) {
        host.webContents.removeListener('render-process-gone', onHostClosed)
        host.webContents.removeListener('did-finish-load', emitStateNow)
      }
      if (host.isFullScreen() !== initialFullscreen) host.setFullScreen(initialFullscreen)
    }

    currentRequest = null
    lastVideoGamma = null
    lastTargetGamma = null
    const settings = deps.settingsStore.get()
    state = createInitialPlayerState({
      volume: settings.player.volume,
      subDelay: settings.defaultSubDelay,
      hdrEnabled: true,
      sessionSeq
    })
    state = { ...state, status: 'idle', muted: settings.player.muted === true }
    deps.emit('player:state', state)

    const finalize = async (): Promise<void> => {
      try {
        await withTimeout(
          Promise.all([
            saveProgress(reqToFinalize, snapshot, wasPositionConfirmed),
            scrobble('stop', reqToFinalize, undefined, snapshot)
          ]),
          FINALIZE_TIMEOUT_MS
        )
      } finally {
        closing = false
        closePromise = null
      }
    }
    // `closing` stays true until the queue reaches finalize, so an open() racing with this
    // close either bails out (stale epoch) or runs strictly afterwards.
    closePromise = serial(finalize)
    return closePromise
  }

  const onHostClosed = (): void => {
    void close()
  }

  const openImpl = async (request: PlayRequest): Promise<void> => {
    if (!isAllowedMediaSource(request)) {
      throw new Error('Indirizzo del flusso non valido')
    }
    const settings = deps.settingsStore.get()
    const wasOpen = playbackWindow !== null
    const host = playbackWindow ?? deps.getMainWindow()
    if (!host || host.isDestroyed()) throw new Error('Finestra principale non disponibile')
    // A close() that lands while this open is awaiting wins: re-check after every await.
    const epoch = closeEpoch

    if (wasOpen && currentRequest) {
      const prevReq = currentRequest
      const prevState = state
      const prevConfirmed = positionConfirmed
      await withTimeout(saveProgress(prevReq, prevState, prevConfirmed), FINALIZE_TIMEOUT_MS)
      void scrobble('stop', prevReq, undefined, prevState)
      if (epoch !== closeEpoch) return
    }

    sessionSeq += 1
    trackSyncSeq += 1
    const mySeq = sessionSeq
    currentRequest = request
    lastVideoGamma = null
    lastTargetGamma = null
    endedEmittedForSeq = -1
    positionConfirmed = false

    state = createInitialPlayerState({
      volume: wasOpen ? state.volume : settings.player.volume,
      subDelay: settings.defaultSubDelay,
      hdrEnabled: true,
      fullscreen: host.isFullScreen(),
      sessionSeq
    })
    state = { ...state, muted: wasOpen ? state.muted : settings.player.muted === true }

    if (!wasOpen) {
      playbackWindow = host
      initialFullscreen = host.isFullScreen()
      host.once('closed', onHostClosed)
      host.on('enter-full-screen', syncFullscreen)
      host.on('leave-full-screen', syncFullscreen)
      host.webContents.once('render-process-gone', onHostClosed)
      host.webContents.on('did-finish-load', emitStateNow)
    }

    emitStateNow()

    try {
      if (!mpvProcess?.isRunning() || !mpvIpc?.isConnected()) {
        await spawnAndConnectMpv(host)
      }
      if (epoch !== closeEpoch) return
      await loadRequestIntoMpv(request)
      if (epoch !== closeEpoch) return
      startProgressTimer()
    } catch (err) {
      // A close() (or a newer open) raced with this one: its state wins, nothing to report.
      if (closing || epoch !== closeEpoch || mySeq !== sessionSeq) return
      log('open failed:', err instanceof Error ? err.message : String(err))
      state = {
        ...state,
        status: 'error',
        error: "Errore durante l'avvio della riproduzione. Riprova."
      }
      emitStateNow()
      emitEndedOnce('error', request)
    }
  }

  const open = (request: PlayRequest): Promise<void> => {
    const epoch = closeEpoch
    return serial(async () => {
      // close() was called after this open() was requested: the user already left.
      if (epoch !== closeEpoch) return
      await openImpl(request)
    })
  }

  // A newly selected embedded track has no packets in the demuxer cache; mpv's own refresh
  // re-reads from far back (slow on a 4K remux over the network), so seek in place to read fresh data now.
  // drop-buffers first: the seekable RAM cache has no packets of the new track, so a plain seek would stay inside it.
  // shortcut: drop-buffers is marked "might be changed or removed" in mpv input.rst; switch to loadfile reload if removed.
  const reloadAtCurrentPosition = async (ipc: MpvIpcClient, seq: number, sSeq: number): Promise<void> => {
    const stale = (): boolean => sessionSeq !== seq || seekSeq !== sSeq
    if (stale()) return
    const pos = await ipc.getProperty<number>('time-pos').catch(() => null)
    if (typeof pos === 'number' && Number.isFinite(pos)) {
      if (stale()) return
      await ipc.command(['drop-buffers']).catch((e) => log('drop-buffers failed, seeking anyway:', String(e)))
      if (stale()) return
      await ipc.command(['seek', Math.max(0, pos), 'absolute+exact'])
    }
  }

  const command = async (cmd: PlayerCommand): Promise<void> => {
    switch (cmd.type) {
      case 'toggleFullscreen':
      case 'setFullscreen': {
        const host = playbackWindow
        if (!host || host.isDestroyed()) return
        host.setFullScreen(cmd.type === 'toggleFullscreen' ? !host.isFullScreen() : cmd.enabled)
        syncFullscreen()
        return
      }
      default:
        break
    }

    const ipc = mpvIpc
    if (!ipc || !ipc.isConnected()) {
      log('command ignored (mpv not connected):', cmd.type)
      return
    }

    switch (cmd.type) {
      case 'togglePause':
        await ipc.command(['cycle', 'pause'])
        break
      case 'setPause':
        await ipc.setProperty('pause', cmd.paused)
        break
      case 'seek':
        seekSeq++
        await ipc.command(['seek', Math.max(0, cmd.positionSec), 'absolute'])
        break
      case 'seekRelative':
        seekSeq++
        await ipc.command(['seek', cmd.deltaSec, 'relative'])
        break
      case 'setVolume': {
        const clamped = Math.max(0, Math.min(130, Math.round(cmd.volume)))
        await ipc.setProperty('volume', clamped)
        pendingPrefs.volume = clamped
        prefsDebouncer.schedule()
        break
      }
      case 'setMuted':
        await ipc.setProperty('mute', cmd.muted)
        pendingPrefs.muted = cmd.muted
        prefsDebouncer.schedule()
        break
      case 'setAudioTrack': {
        trackSyncSeq += 1
        const seq = sessionSeq
        const sSeq = seekSeq
        await ipc.setProperty('aid', cmd.aid === null ? 'no' : cmd.aid)
        if (!closing && sessionSeq === seq) {
          state = { ...state, selectedAid: cmd.aid }
          emitStateNow()
        }
        if (cmd.aid !== null) {
          await reloadAtCurrentPosition(ipc, seq, sSeq)
        }
        break
      }
      case 'setSubTrack': {
        trackSyncSeq += 1
        const seq = sessionSeq
        const sSeq = seekSeq
        await ipc.setProperty('sid', cmd.sid === null ? 'no' : cmd.sid)
        if (!closing && sessionSeq === seq) {
          state = { ...state, selectedSid: cmd.sid }
          emitStateNow()
        }
        // external subs are fetched whole, nothing to re-read from the demuxer
        const isExternal = cmd.sid !== null && state.subTracks.some((t) => t.id === cmd.sid && t.external)
        if (cmd.sid !== null && !isExternal) {
          await reloadAtCurrentPosition(ipc, seq, sSeq)
        }
        break
      }
      case 'addExternalSub': {
        trackSyncSeq += 1
        if (currentRequest?.localFile || !isHttpUrl(cmd.url)) {
          log('addExternalSub rejected: local file or not an http(s) URL')
          return
        }
        const args: unknown[] = ['sub-add', cmd.url, 'select']
        if (cmd.title || cmd.lang) {
          args.push(cmd.title ?? '')
        }
        if (cmd.lang) {
          args.push(cmd.lang)
        }
        const seq = sessionSeq
        await ipc.command(args)
        void syncActiveTracks(ipc, seq)
        break
      }
      case 'setSubDelay': {
        const rounded = Math.round(cmd.delaySec * 100) / 100
        await ipc.setProperty('sub-delay', rounded)
        break
      }
      case 'adjustSubDelay': {
        // Relative on the mpv side: rapid clicks never lose increments.
        await ipc.command(['add', 'sub-delay', cmd.deltaSec])
        break
      }
      case 'setSubStyle': {
        const merged = { ...deps.settingsStore.get().subStyle, ...cmd.style }
        const props = buildSubStyleProps(merged)
        await Promise.all(Object.entries(props).map(([k, v]) => ipc.setProperty(k, v)))
        break
      }
      case 'setHdr': {
        // HDR is automatic now (follows the Windows display); kept only for contract compatibility.
        break
      }
    }
  }

  return {
    open,
    command,
    close,
    killNow: cleanupMpv,
    getSession: () => currentRequest,
    getState: () => state
  }
}
