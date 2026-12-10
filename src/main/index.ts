import { join } from 'node:path'
import { app, BrowserWindow, ipcMain, safeStorage } from 'electron'
import { buildAppHandlers } from './ipc/handlers'
import { registerIpcHandlers, sendIpcEvent } from './ipc/registry'
import { createElectronSafeStorageCrypto, createSecretStore } from './store/secrets'
import { createSettingsStore, type SettingsStore } from './store/settings'
import { createMainWindow } from './windows'
// --- WP3 wiring ---
import type { PlayRequest } from '@shared/types'
import { createWp3Module, type Wp3Module } from './ipc/handlers/wp3'
import type { LibraryService, TraktScrobbleService } from './services'
// --- end WP3 wiring ---

let mainWindow: BrowserWindow | null = null
let settingsStore: SettingsStore | null = null
// --- WP3 wiring ---
let wp3Module: Wp3Module | null = null
// --- end WP3 wiring ---

app.whenReady().then(() => {
  const userDataDir = app.getPath('userData')
  settingsStore = createSettingsStore({ filePath: join(userDataDir, 'settings.json') })
  const secretStore = createSecretStore({
    filePath: join(userDataDir, 'secrets.json'),
    crypto: createElectronSafeStorageCrypto(safeStorage)
  })

  // --- WP3 wiring ---
  // WIRING: replace at merge
  const noopLibrary: LibraryService = {
    saveProgress: async () => {},
    markWatched: async () => {},
    getProgress: async () => null
  }
  // WIRING: replace at merge
  const noopTrakt: TraktScrobbleService = {
    scrobble: async () => {}
  }
  wp3Module = createWp3Module({
    settingsStore,
    library: noopLibrary,
    trakt: noopTrakt,
    getMainWindow: () => mainWindow,
    emit: (event, payload) => sendIpcEvent(mainWindow?.webContents, event, payload)
  })
  const handlers = buildAppHandlers(
    { settings: settingsStore, secrets: secretStore },
    wp3Module.handlers
  )
  // --- end WP3 wiring ---
  registerIpcHandlers(ipcMain, handlers)

  mainWindow = createMainWindow()
  mainWindow.on('closed', () => {
    mainWindow = null
  })

  // --- WP3 wiring ---
  // Dev-only smoke trigger: LESTREAMING_TEST_STREAM=<url> [LESTREAMING_TEST_AUTOMATION=1]
  const testStreamUrl = !app.isPackaged ? process.env['LESTREAMING_TEST_STREAM'] : undefined
  if (testStreamUrl && wp3Module) {
    const session = wp3Module.session
    const req: PlayRequest = {
      metaId: 'tt0000000',
      type: 'movie',
      videoId: 'tt0000000',
      title: process.env['LESTREAMING_TEST_TITLE'] || 'Big Buck Bunny (Test WP3)',
      stream: {
        addonName: 'TestStream',
        url: testStreamUrl,
        title: 'Test Stream 1080p',
        resolution: '1080p',
        hdr: null,
        remux: false,
        languages: ['eng'],
        cached: true
      }
    }
    const runTestTrigger = async (): Promise<void> => {
      await new Promise((r) => setTimeout(r, 800))
      console.log('[WP3-TEST] Opening player for:', testStreamUrl)
      await session.open(req)
      if (process.env['LESTREAMING_TEST_AUTOMATION'] !== '1') return

      const waitFor = async (pred: () => boolean, ms = 15_000): Promise<boolean> => {
        const start = Date.now()
        while (Date.now() - start < ms) {
          if (pred()) return true
          await new Promise((r) => setTimeout(r, 150))
        }
        return false
      }

      const loaded = await waitFor(() => session.getState().fileLoaded === true && session.getState().durationSec > 0)
      console.log('[WP3-TEST] Loaded:', loaded, 'state:', JSON.stringify(session.getState()))
      await new Promise((r) => setTimeout(r, 1000))

      await session.command({ type: 'seek', positionSec: 3 })
      await new Promise((r) => setTimeout(r, 400))
      await session.command({ type: 'setVolume', volume: 75 })
      await session.command({ type: 'adjustSubDelay', deltaSec: 0.5 })
      await session.command({ type: 'setPause', paused: true })
      await new Promise((r) => setTimeout(r, 500))
      console.log('[WP3-TEST] After commands:', JSON.stringify({
        status: session.getState().status,
        paused: session.getState().paused,
        positionSec: session.getState().positionSec,
        durationSec: session.getState().durationSec,
        volume: session.getState().volume,
        subDelay: session.getState().subDelay
      }))

      const wins = session.getWindows()
      if (wins && !wins.playerWin.isDestroyed() && !wins.overlayWin.isDestroyed()) {
        wins.playerWin.setBounds({ x: 120, y: 90, width: 1024, height: 600 })
        await new Promise((r) => setTimeout(r, 350))
        console.log('[WP3-TEST] Bounds after move/resize:', JSON.stringify({
          playerContent: wins.playerWin.getContentBounds(),
          overlay: wins.overlayWin.getBounds()
        }))
      }

      const holdMs = Number(process.env['LESTREAMING_TEST_HOLD_MS'] || '0')
      if (holdMs > 0) {
        await new Promise((r) => setTimeout(r, holdMs))
      }

      await session.command({ type: 'setPause', paused: false })
      await new Promise((r) => setTimeout(r, 400))
      await session.close()
      await new Promise((r) => setTimeout(r, 350))
      console.log('[WP3-TEST] Closed. mainVisible:', mainWindow?.isVisible() ?? false)
      if (process.env['LESTREAMING_TEST_QUIT'] === '1') {
        app.quit()
      }
    }
    mainWindow.once('ready-to-show', () => {
      void runTestTrigger()
    })
  }
  // --- end WP3 wiring ---

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createMainWindow()
    }
  })
})

app.on('before-quit', () => {
  // --- WP3 wiring ---
  void wp3Module?.session.close()
  // --- end WP3 wiring ---
  void settingsStore?.flush()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
