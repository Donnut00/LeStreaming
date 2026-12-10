import type { BaseWindow, BrowserWindow } from 'electron'
import type { LeEventName, LeEvents, PlayerEndedEvent } from '@shared/ipc'
import type {
  MetaPreview,
  PlayerCommand,
  PlayerState,
  PlayRequest,
  Progress
} from '@shared/types'
import { sendIpcEvent } from '../ipc/registry'
import type { LibraryService, TraktScrobbleService } from '../services'
import type { SettingsStore } from '../store/settings'
import { MpvIpcClient, type MpvEndFileEvent, type MpvPropertyChangeEvent } from './mpvIpc'
import {
  buildHdrProps,
  buildSubStyleProps,
  MpvProcess,
  readWindowHwnd,
  type MpvCrashEvent
} from './mpvProcess'
import {
  createInitialPlayerState,
  isHdrGamma,
  reduceEndFile,
  reduceFileLoaded,
  reduceMpvProperty
} from './stateReducer'
import { createPlayerWindows, type PlayerWindows } from './windows'

const OBSERVED_PROPERTIES: readonly string[] = [
  'time-pos',
  'duration',
  'pause',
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
  'video-params'
]

const THROTTLED_PROPS = new Set<string>([
  'time-pos',
  'demuxer-cache-time',
  'cache-buffering-state'
])

const STATE_PUSH_MIN_INTERVAL_MS = 250
const PROGRESS_SAVE_INTERVAL_MS = 10_000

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
  getSession(): PlayRequest | null
  getState(): PlayerState
  getWindows(): PlayerWindows | null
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

export function createPlayerSessionManager(deps: PlayerSessionDeps): PlayerSessionManager {
  let pipeCounter = 0
  let sessionSeq = 0
  let currentRequest: PlayRequest | null = null
  let windows: PlayerWindows | null = null
  let mpvProcess: MpvProcess | null = null
  let mpvIpc: MpvIpcClient | null = null
  let state: PlayerState = createInitialPlayerState({
    volume: deps.settingsStore.get().player.volume,
    subDelay: deps.settingsStore.get().defaultSubDelay,
    hdrEnabled: deps.settingsStore.get().player.hdr
  })
  let lastVideoGamma: string | null = null
  let progressTimer: ReturnType<typeof setInterval> | null = null
  let throttleTimer: ReturnType<typeof setTimeout> | null = null
  let lastStateEmitAt = 0
  let closing = false
  let endedEmittedForSeq = -1
  let replacingFile = false
  let traktStartedForSeq = -1

  const broadcast = <E extends LeEventName>(event: E, payload: LeEvents[E]): void => {
    deps.emit(event, payload)
    if (windows && !windows.overlayWin.isDestroyed()) {
      sendIpcEvent(windows.overlayWin.webContents, event, payload)
    }
  }

  const emitStateNow = (): void => {
    if (throttleTimer) {
      clearTimeout(throttleTimer)
      throttleTimer = null
    }
    lastStateEmitAt = Date.now()
    broadcast('player:state', state)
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

  const emitEndedOnce = (reason: PlayerEndedEvent['reason'], req: PlayRequest | null): void => {
    if (!req || endedEmittedForSeq === sessionSeq) return
    endedEmittedForSeq = sessionSeq
    broadcast('player:ended', {
      metaId: req.metaId,
      videoId: req.videoId,
      reason,
      positionSec: state.positionSec,
      durationSec: state.durationSec
    })
  }

  const saveProgress = async (req: PlayRequest | null): Promise<void> => {
    if (!req) return
    if (state.durationSec <= 0 && state.positionSec <= 0) return
    const progress: Progress = {
      videoId: req.videoId,
      metaId: req.metaId,
      type: req.type,
      positionSec: Math.max(0, state.positionSec),
      durationSec: Math.max(0, state.durationSec),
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
    overridePct?: number
  ): Promise<void> => {
    if (!req) return
    const pct = overridePct ?? calcProgressPct(state.positionSec, state.durationSec)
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

  const spawnAndConnectMpv = async (playerWin: BaseWindow): Promise<void> => {
    cleanupMpv()
    const settings = deps.settingsStore.get()
    const hwnd = readWindowHwnd(playerWin.getNativeWindowHandle())
    const pipePath = String.raw`\\.\pipe\lestreaming-mpv-${process.pid}-${++pipeCounter}`

    const proc = new MpvProcess()
    mpvProcess = proc

    proc.on('crash', (ev: MpvCrashEvent) => {
      if (closing) return
      state = { ...state, status: 'error', error: ev.message }
      emitStateNow()
      emitEndedOnce('error', currentRequest)
    })

    proc.start(settings, hwnd, pipePath)

    const ipc = new MpvIpcClient()
    mpvIpc = ipc

    await ipc.connect(pipePath, { timeoutMs: 5000, retryDelayMs: 80 })

    ipc.on('property-change', (ev: MpvPropertyChangeEvent) => {
      if (closing) return
      const prevPaused = state.paused
      if (ev.name === 'video-params' && ev.data && typeof ev.data === 'object') {
        const gamma = (ev.data as { gamma?: unknown }).gamma
        lastVideoGamma = typeof gamma === 'string' ? gamma : null
      }
      const hdrEnabled = state.hdrEnabled ?? deps.settingsStore.get().player.hdr
      state = reduceMpvProperty(state, ev.name, ev.data, { hdrEnabled, lastVideoGamma })
      const isThrottled = THROTTLED_PROPS.has(ev.name)
      scheduleStateEmit(!isThrottled)

      if (ev.name === 'pause' && typeof ev.data === 'boolean' && ev.data !== prevPaused && state.fileLoaded) {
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
      replacingFile = false
      state = reduceFileLoaded(state)
      emitStateNow()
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

    ipc.on('end-file', (ev: MpvEndFileEvent) => {
      if (closing) return
      if (ev.reason === 'replace' || ev.reason === 'stop' || ev.reason === 'quit') {
        if (replacingFile) {
          replacingFile = false
        }
        return
      }
      if (ev.reason === 'eof') {
        state = reduceEndFile(state, 'eof')
        emitStateNow()
        void saveProgress(currentRequest)
        void scrobble('stop', currentRequest, 100)
        emitEndedOnce('eof', currentRequest)
      } else if (ev.reason === 'error') {
        const detail = ev.fileError ? ` (${ev.fileError})` : ''
        state = reduceEndFile(
          state,
          'error',
          `Impossibile riprodurre questo flusso${detail}. Riprova o scegli un'altra fonte.`
        )
        emitStateNow()
        emitEndedOnce('error', currentRequest)
      }
    })

    ipc.on('error', () => {
      // Socket errors during teardown are handled via close/crash
    })

    await Promise.all(
      OBSERVED_PROPERTIES.map((prop, index) => ipc.observeProperty(index + 1, prop))
    )
  }

  const loadRequestIntoMpv = async (req: PlayRequest): Promise<void> => {
    if (!mpvIpc || !mpvIpc.isConnected()) {
      throw new Error('Lettore video non connesso')
    }
    const headerFields = formatHeaderFields(req.stream.proxyHeaders?.request)
    if (headerFields.length > 0) {
      await mpvIpc.setProperty('http-header-fields', headerFields)
    } else {
      await mpvIpc.setProperty('http-header-fields', []).catch(() => {})
    }

    const options: Record<string, string> = {}
    if (typeof req.startAtSec === 'number' && Number.isFinite(req.startAtSec) && req.startAtSec > 0) {
      options.start = String(Math.floor(req.startAtSec))
    }
    if (headerFields.length > 0) {
      options['http-header-fields'] = headerFields.join(',')
    }

    if (Object.keys(options).length > 0) {
      await mpvIpc.command(['loadfile', req.stream.url, 'replace', -1, options])
    } else {
      await mpvIpc.command(['loadfile', req.stream.url, 'replace'])
    }
    await mpvIpc.setProperty('pause', false)
  }

  const close = async (): Promise<void> => {
    if (closing) return
    closing = true
    stopProgressTimer()
    if (throttleTimer) {
      clearTimeout(throttleTimer)
      throttleTimer = null
    }

    const reqToFinalize = currentRequest
    try {
      await saveProgress(reqToFinalize)
      await scrobble('stop', reqToFinalize)
    } finally {
      emitEndedOnce('stop', reqToFinalize)
      cleanupMpv()

      const winToDestroy = windows
      windows = null
      winToDestroy?.destroy()

      currentRequest = null
      lastVideoGamma = null
      const settings = deps.settingsStore.get()
      state = createInitialPlayerState({
        volume: settings.player.volume,
        subDelay: settings.defaultSubDelay,
        hdrEnabled: settings.player.hdr,
        sessionSeq
      })
      state = { ...state, status: 'idle' }

      const mainWindow = deps.getMainWindow()
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.show()
        mainWindow.focus()
      }
      deps.emit('player:state', state)
      closing = false
    }
  }

  const open = async (request: PlayRequest): Promise<void> => {
    const settings = deps.settingsStore.get()
    const wasOpen = windows !== null && !windows.playerWin.isDestroyed()

    if (wasOpen && currentRequest) {
      await saveProgress(currentRequest)
      await scrobble('stop', currentRequest)
      replacingFile = true
    }

    sessionSeq += 1
    currentRequest = request
    lastVideoGamma = null
    endedEmittedForSeq = -1
    traktStartedForSeq = -1

    state = createInitialPlayerState({
      volume: wasOpen ? state.volume : settings.player.volume,
      subDelay: settings.defaultSubDelay,
      hdrEnabled: settings.player.hdr,
      fullscreen: wasOpen ? windows?.isFullscreen() ?? false : false,
      sessionSeq
    })
    state = { ...state, muted: wasOpen ? state.muted : false }

    if (!wasOpen) {
      const mainWindow = deps.getMainWindow()
      windows = createPlayerWindows({
        mainWindow,
        onPlayerClosed: () => {
          void close()
        },
        onOverlayReady: () => {
          emitStateNow()
        },
        onFullscreenChanged: (fs) => {
          state = { ...state, fullscreen: fs }
          emitStateNow()
        }
      })
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.hide()
      }
    }

    emitStateNow()

    try {
      if (!mpvProcess?.isRunning() || !mpvIpc?.isConnected()) {
        await spawnAndConnectMpv(windows!.playerWin)
      }
      await loadRequestIntoMpv(request)
      startProgressTimer()
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      state = {
        ...state,
        status: 'error',
        error: `Errore durante l'avvio della riproduzione: ${msg}`
      }
      emitStateNow()
      emitEndedOnce('error', request)
    }
  }

  const command = async (cmd: PlayerCommand): Promise<void> => {
    switch (cmd.type) {
      case 'toggleFullscreen': {
        if (!windows) return
        const next = windows.setFullscreen(!windows.isFullscreen())
        state = { ...state, fullscreen: next }
        emitStateNow()
        return
      }
      case 'setFullscreen': {
        if (!windows) return
        const next = windows.setFullscreen(cmd.enabled)
        state = { ...state, fullscreen: next }
        emitStateNow()
        return
      }
      default:
        break
    }

    if (!mpvIpc || !mpvIpc.isConnected()) return

    switch (cmd.type) {
      case 'togglePause':
        await mpvIpc.command(['cycle', 'pause'])
        break
      case 'setPause':
        await mpvIpc.setProperty('pause', cmd.paused)
        break
      case 'seek':
        await mpvIpc.command(['seek', Math.max(0, cmd.positionSec), 'absolute'])
        break
      case 'seekRelative':
        await mpvIpc.command(['seek', cmd.deltaSec, 'relative'])
        break
      case 'setVolume': {
        const clamped = Math.max(0, Math.min(130, Math.round(cmd.volume)))
        await mpvIpc.setProperty('volume', clamped)
        break
      }
      case 'setMuted':
        await mpvIpc.setProperty('mute', cmd.muted)
        break
      case 'setAudioTrack':
        await mpvIpc.setProperty('aid', cmd.aid === null ? 'no' : cmd.aid)
        break
      case 'setSubTrack':
        await mpvIpc.setProperty('sid', cmd.sid === null ? 'no' : cmd.sid)
        break
      case 'addExternalSub': {
        const args: unknown[] = ['sub-add', cmd.url, 'select']
        if (cmd.title || cmd.lang) {
          args.push(cmd.title ?? '')
        }
        if (cmd.lang) {
          args.push(cmd.lang)
        }
        await mpvIpc.command(args)
        break
      }
      case 'setSubDelay': {
        const rounded = Math.round(cmd.delaySec * 100) / 100
        await mpvIpc.setProperty('sub-delay', rounded)
        break
      }
      case 'adjustSubDelay': {
        const next = Math.round((state.subDelay + cmd.deltaSec) * 10) / 10
        await mpvIpc.setProperty('sub-delay', next)
        break
      }
      case 'setSubStyle': {
        const merged = { ...deps.settingsStore.get().subStyle, ...cmd.style }
        const props = buildSubStyleProps(merged)
        await Promise.all(
          Object.entries(props).map(([k, v]) => mpvIpc!.setProperty(k, v))
        )
        break
      }
      case 'setHdr': {
        const props = buildHdrProps(cmd.enabled)
        await Promise.all(
          Object.entries(props).map(([k, v]) => mpvIpc!.setProperty(k, v))
        )
        deps.settingsStore.update({ player: { hdr: cmd.enabled } })
        state = {
          ...state,
          hdrEnabled: cmd.enabled,
          hdrActive: cmd.enabled && isHdrGamma(lastVideoGamma)
        }
        emitStateNow()
        break
      }
    }
  }

  return {
    open,
    command,
    close,
    getSession: () => currentRequest,
    getState: () => state,
    getWindows: () => windows
  }
}
