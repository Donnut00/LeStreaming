import { join } from 'node:path'
import { BaseWindow, BrowserWindow, screen, type Rectangle } from 'electron'

export interface PlayerWindows {
  playerWin: BaseWindow
  overlayWin: BrowserWindow
  syncBounds: () => void
  setFullscreen: (enabled: boolean) => boolean
  isFullscreen: () => boolean
  /** Move the (frameless) player window by a delta in DIP; no-op in fullscreen/maximized. */
  moveBy: (dx: number, dy: number) => void
  /** Resize the player window by a delta in DIP (min size enforced); no-op in fullscreen/maximized. */
  resizeBy: (dw: number, dh: number) => void
  destroy: () => void
}

export interface CreatePlayerWindowsOptions {
  mainWindow: BrowserWindow | null
  onPlayerClosed: () => void
  onOverlayReady: () => void
  onFullscreenChanged: (fullscreen: boolean) => void
}

const MIN_WIDTH = 640
const MIN_HEIGHT = 360
const DRIFT_CHECK_INTERVAL_MS = 1000

function getInitialBounds(mainWindow: BrowserWindow | null): Rectangle {
  if (mainWindow && !mainWindow.isDestroyed()) {
    return mainWindow.getBounds()
  }
  const primary = screen.getPrimaryDisplay().workArea
  const width = Math.min(1280, primary.width)
  const height = Math.min(760, primary.height)
  return {
    x: Math.round(primary.x + (primary.width - width) / 2),
    y: Math.round(primary.y + (primary.height - height) / 2),
    width,
    height
  }
}

function sameBounds(a: Rectangle, b: Rectangle): boolean {
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height
}

export function createPlayerWindows(options: CreatePlayerWindowsOptions): PlayerWindows {
  const initialBounds = getInitialBounds(options.mainWindow)
  const preloadPath = join(__dirname, '../preload/index.js')

  // BaseWindow with transparent: true hosts mpv --wid directly without an opaque
  // Chromium DirectComposition surface occluding mpv's D3D11 flip-model swapchain.
  // Frameless transparent windows have no native drag/resize frame on Windows: the
  // overlay top bar / corner grip drive moveBy/resizeBy (see PlayerOverlay).
  const playerWin = new BaseWindow({
    x: initialBounds.x,
    y: initialBounds.y,
    width: initialBounds.width,
    height: initialBounds.height,
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    frame: false,
    transparent: true,
    autoHideMenuBar: true,
    show: true,
    resizable: true,
    minimizable: true,
    maximizable: true
  })

  const overlayWin = new BrowserWindow({
    x: initialBounds.x,
    y: initialBounds.y,
    width: initialBounds.width,
    height: initialBounds.height,
    parent: playerWin,
    transparent: true,
    frame: false,
    focusable: true,
    skipTaskbar: true,
    hasShadow: false,
    resizable: false,
    show: false,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })

  let destroyed = false
  let overlayReady = false
  let overlayReloaded = false
  let fullscreen = false
  let restoreBounds: Rectangle | null = null
  let delayedSyncTimer: ReturnType<typeof setTimeout> | null = null
  let fullscreenCheckTimer: ReturnType<typeof setTimeout> | null = null
  let driftTimer: ReturnType<typeof setInterval> | null = null

  const syncBounds = (): void => {
    if (destroyed || playerWin.isDestroyed() || overlayWin.isDestroyed()) return
    if (playerWin.isMinimized()) {
      if (overlayWin.isVisible()) overlayWin.hide()
      return
    }
    const bounds = playerWin.getContentBounds()
    if (bounds.width <= 0 || bounds.height <= 0) return
    overlayWin.setBounds(bounds, false)
  }

  const focusOverlay = (): void => {
    if (destroyed || overlayWin.isDestroyed() || !overlayReady) return
    if (playerWin.isMinimized() || !overlayWin.isVisible()) return
    overlayWin.focus()
  }

  const scheduleDelayedSync = (focus = true): void => {
    syncBounds()
    if (delayedSyncTimer) clearTimeout(delayedSyncTimer)
    delayedSyncTimer = setTimeout(() => {
      delayedSyncTimer = null
      syncBounds()
      if (focus) focusOverlay()
    }, 60)
  }

  const onMinimize = (): void => {
    if (!destroyed && !overlayWin.isDestroyed()) {
      overlayWin.hide()
    }
  }

  const onRestore = (): void => {
    // The overlay is created hidden and only shown at ready-to-show.
    if (!destroyed && !overlayWin.isDestroyed() && overlayReady) {
      syncBounds()
      overlayWin.show()
      overlayWin.focus()
    }
  }

  const onEnterFullscreen = (): void => {
    if (!fullscreen) {
      fullscreen = true
      options.onFullscreenChanged(true)
    }
    scheduleDelayedSync()
  }

  const onLeaveFullscreen = (): void => {
    if (fullscreen) {
      fullscreen = false
      options.onFullscreenChanged(false)
    }
    scheduleDelayedSync()
  }

  const onDisplayChanged = (): void => {
    scheduleDelayedSync(false)
  }

  const onPlayerFocus = (): void => {
    focusOverlay()
  }

  playerWin.on('move', syncBounds)
  playerWin.on('moved', syncBounds)
  playerWin.on('resize', syncBounds)
  playerWin.on('resized', syncBounds)
  playerWin.on('maximize', scheduleDelayedSync)
  playerWin.on('unmaximize', scheduleDelayedSync)
  playerWin.on('enter-full-screen', onEnterFullscreen)
  playerWin.on('leave-full-screen', onLeaveFullscreen)
  playerWin.on('minimize', onMinimize)
  playerWin.on('restore', onRestore)
  playerWin.on('show', onRestore)
  playerWin.on('focus', onPlayerFocus)
  screen.on('display-metrics-changed', onDisplayChanged)
  screen.on('display-added', onDisplayChanged)
  screen.on('display-removed', onDisplayChanged)

  const clearTimers = (): void => {
    if (delayedSyncTimer) {
      clearTimeout(delayedSyncTimer)
      delayedSyncTimer = null
    }
    if (fullscreenCheckTimer) {
      clearTimeout(fullscreenCheckTimer)
      fullscreenCheckTimer = null
    }
    if (driftTimer) {
      clearInterval(driftTimer)
      driftTimer = null
    }
  }

  const removeScreenListeners = (): void => {
    screen.removeListener('display-metrics-changed', onDisplayChanged)
    screen.removeListener('display-added', onDisplayChanged)
    screen.removeListener('display-removed', onDisplayChanged)
  }

  // Mixed-DPI / missed move events: periodically realign the overlay with the host.
  driftTimer = setInterval(() => {
    if (destroyed || playerWin.isDestroyed() || overlayWin.isDestroyed()) return
    if (playerWin.isMinimized() || !overlayWin.isVisible()) return
    const target = playerWin.getContentBounds()
    if (target.width > 0 && target.height > 0 && !sameBounds(overlayWin.getBounds(), target)) {
      syncBounds()
    }
  }, DRIFT_CHECK_INTERVAL_MS)

  playerWin.on('closed', () => {
    clearTimers()
    removeScreenListeners()
    if (!destroyed) {
      destroyed = true
      if (!overlayWin.isDestroyed()) overlayWin.destroy()
      options.onPlayerClosed()
    }
  })

  // Overlay closed (Alt+F4 with overlay focused) or crashed = player without controls:
  // treat it as closing the whole player.
  overlayWin.on('close', (event) => {
    if (destroyed) return
    event.preventDefault()
    options.onPlayerClosed()
  })

  overlayWin.webContents.on('render-process-gone', () => {
    if (destroyed || overlayWin.isDestroyed()) return
    if (!overlayReloaded) {
      overlayReloaded = true
      overlayWin.reload()
      return
    }
    options.onPlayerClosed()
  })

  overlayWin.once('ready-to-show', () => {
    if (destroyed || overlayWin.isDestroyed()) return
    overlayReady = true
    syncBounds()
    overlayWin.show()
    overlayWin.focus()
  })

  overlayWin.webContents.on('did-finish-load', () => {
    if (!destroyed) {
      syncBounds()
      options.onOverlayReady()
    }
  })

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (devUrl) {
    const cleanUrl = devUrl.replace(new RegExp('/+$'), '')
    void overlayWin.loadURL(`${cleanUrl}/#/player`)
  } else {
    void overlayWin.loadFile(join(__dirname, '../renderer/index.html'), { hash: '/player' })
  }

  const setFullscreen = (enabled: boolean): boolean => {
    if (destroyed || playerWin.isDestroyed()) return false
    if (enabled === fullscreen) return fullscreen
    if (enabled) {
      restoreBounds = playerWin.getBounds()
      const display = screen.getDisplayMatching(restoreBounds)
      fullscreen = true
      playerWin.setFullScreen(true)
      // On Windows, a transparent frameless BaseWindow may not honour setFullScreen:
      // only if the native fullscreen did not take effect, fall back to exact display bounds.
      if (fullscreenCheckTimer) clearTimeout(fullscreenCheckTimer)
      fullscreenCheckTimer = setTimeout(() => {
        fullscreenCheckTimer = null
        if (destroyed || playerWin.isDestroyed() || !fullscreen) return
        if (!sameBounds(playerWin.getBounds(), display.bounds)) {
          playerWin.setBounds(display.bounds, false)
        }
        scheduleDelayedSync()
      }, 250)
      options.onFullscreenChanged(true)
      scheduleDelayedSync()
      return true
    }
    fullscreen = false
    if (fullscreenCheckTimer) {
      clearTimeout(fullscreenCheckTimer)
      fullscreenCheckTimer = null
    }
    playerWin.setFullScreen(false)
    if (restoreBounds) {
      playerWin.setBounds(restoreBounds, false)
      restoreBounds = null
    }
    options.onFullscreenChanged(false)
    scheduleDelayedSync()
    return false
  }

  const isFullscreen = (): boolean => {
    if (destroyed || playerWin.isDestroyed()) return false
    return fullscreen || playerWin.isFullScreen()
  }

  const canReshape = (): boolean =>
    !destroyed &&
    !playerWin.isDestroyed() &&
    !isFullscreen() &&
    !playerWin.isMaximized() &&
    !playerWin.isMinimized()

  const moveBy = (dx: number, dy: number): void => {
    if (!canReshape() || !Number.isFinite(dx) || !Number.isFinite(dy)) return
    const b = playerWin.getBounds()
    playerWin.setBounds(
      { x: Math.round(b.x + dx), y: Math.round(b.y + dy), width: b.width, height: b.height },
      false
    )
    syncBounds()
  }

  const resizeBy = (dw: number, dh: number): void => {
    if (!canReshape() || !Number.isFinite(dw) || !Number.isFinite(dh)) return
    const b = playerWin.getBounds()
    playerWin.setBounds(
      {
        x: b.x,
        y: b.y,
        width: Math.max(MIN_WIDTH, Math.round(b.width + dw)),
        height: Math.max(MIN_HEIGHT, Math.round(b.height + dh))
      },
      false
    )
    syncBounds()
  }

  const destroy = (): void => {
    if (destroyed) return
    destroyed = true
    clearTimers()
    removeScreenListeners()
    if (!overlayWin.isDestroyed()) {
      overlayWin.destroy()
    }
    if (!playerWin.isDestroyed()) {
      playerWin.destroy()
    }
  }

  return {
    playerWin,
    overlayWin,
    syncBounds,
    setFullscreen,
    isFullscreen,
    moveBy,
    resizeBy,
    destroy
  }
}
