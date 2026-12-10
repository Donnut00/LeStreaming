import { join } from 'node:path'
import { BaseWindow, BrowserWindow, screen, type Rectangle } from 'electron'

export interface PlayerWindows {
  playerWin: BaseWindow
  overlayWin: BrowserWindow
  syncBounds: () => void
  setFullscreen: (enabled: boolean) => boolean
  isFullscreen: () => boolean
  destroy: () => void
}

export interface CreatePlayerWindowsOptions {
  mainWindow: BrowserWindow | null
  onPlayerClosed: () => void
  onOverlayReady: () => void
  onFullscreenChanged: (fullscreen: boolean) => void
}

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

export function createPlayerWindows(options: CreatePlayerWindowsOptions): PlayerWindows {
  const initialBounds = getInitialBounds(options.mainWindow)
  const preloadPath = join(__dirname, '../preload/index.js')

  // BaseWindow with transparent: true hosts mpv --wid directly without an opaque
  // Chromium DirectComposition surface occluding mpv's D3D11 flip-model swapchain.
  const playerWin = new BaseWindow({
    x: initialBounds.x,
    y: initialBounds.y,
    width: initialBounds.width,
    height: initialBounds.height,
    minWidth: 640,
    minHeight: 360,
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
  let fullscreen = false
  let restoreBounds: Rectangle | null = null
  let delayedSyncTimer: ReturnType<typeof setTimeout> | null = null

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

  const scheduleDelayedSync = (): void => {
    syncBounds()
    if (delayedSyncTimer) clearTimeout(delayedSyncTimer)
    delayedSyncTimer = setTimeout(() => {
      delayedSyncTimer = null
      syncBounds()
    }, 60)
  }

  const onMinimize = (): void => {
    if (!destroyed && !overlayWin.isDestroyed()) {
      overlayWin.hide()
    }
  }

  const onRestore = (): void => {
    if (!destroyed && !overlayWin.isDestroyed()) {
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

  const onDisplayMetricsChanged = (): void => {
    scheduleDelayedSync()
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
  screen.on('display-metrics-changed', onDisplayMetricsChanged)

  playerWin.on('closed', () => {
    if (delayedSyncTimer) {
      clearTimeout(delayedSyncTimer)
      delayedSyncTimer = null
    }
    screen.removeListener('display-metrics-changed', onDisplayMetricsChanged)
    if (!destroyed) {
      destroyed = true
      options.onPlayerClosed()
    }
  })

  overlayWin.once('ready-to-show', () => {
    if (destroyed || overlayWin.isDestroyed()) return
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
      // On Windows, transparent frameless BaseWindow may not toggle isFullScreen()
      // or emit enter-full-screen; ensure exact display bounds explicitly.
      playerWin.setBounds(display.bounds, false)
      options.onFullscreenChanged(true)
      scheduleDelayedSync()
      return true
    }
    fullscreen = false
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

  const destroy = (): void => {
    if (destroyed) return
    destroyed = true
    if (delayedSyncTimer) {
      clearTimeout(delayedSyncTimer)
      delayedSyncTimer = null
    }
    screen.removeListener('display-metrics-changed', onDisplayMetricsChanged)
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
    destroy
  }
}
