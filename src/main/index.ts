import { join } from 'node:path'
import { app, BrowserWindow, ipcMain, safeStorage } from 'electron'
import { buildAppHandlers } from './ipc/handlers'
import { registerIpcHandlers, sendIpcEvent } from './ipc/registry'
import { createElectronSafeStorageCrypto, createSecretStore } from './store/secrets'
import { createSettingsStore, type SettingsStore } from './store/settings'
import { createMainWindow } from './windows'
// --- WP1 wiring ---
import { net } from 'electron'
import { createWp1Module } from './ipc/handlers/wp1'
// --- end WP1 wiring ---
// --- WP3 wiring ---
import { execFile } from 'node:child_process'
import { screen } from 'electron'
import type { PlayRequest } from '@shared/types'
import type { LeEventName, LeEvents } from '@shared/ipc'
import { createWp3Module, type Wp3Module } from './ipc/handlers/wp3'
// --- end WP3 wiring ---
// --- WP2 wiring ---
import { createWp2Module } from './ipc/handlers/wp2'
// --- end WP2 wiring ---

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

  const broadcast: <E extends LeEventName>(event: E, payload: LeEvents[E]) => void = (event, payload) => {
    for (const window of BrowserWindow.getAllWindows()) sendIpcEvent(window.webContents, event, payload)
  }

  // --- WP1 wiring ---
  const wp1Module = createWp1Module({
    userDataDir,
    settings: settingsStore,
    secrets: secretStore,
    request: net.fetch,
    emit: broadcast
  })
  // --- end WP1 wiring ---

  // --- WP2 wiring ---
  const wp2Module = createWp2Module({
    registry: wp1Module.services.registry,
    client: wp1Module.services.client,
    meta: wp1Module.services.meta,
    settings: settingsStore,
    secrets: secretStore,
    emit: broadcast
  })
  // Torrentio is preinstalled: install it with the saved/default config when missing.
  void wp1Module.services.registry
    .list()
    .then(async (addons) => {
      if (!addons.some((addon) => addon.id === 'com.stremio.torrentio.addon') && settingsStore) {
        await wp2Module.handlers.addonsSaveTorrentioConfig?.(settingsStore.get().torrentio)
      }
    })
    .catch(() => {
      /* offline at first start: retried at next launch */
    })
  // --- end WP2 wiring ---

  // --- WP3 wiring ---
  wp3Module = createWp3Module({
    settingsStore,
    library: wp1Module.services.library,
    trakt: wp2Module.services.trakt,
    getMainWindow: () => mainWindow,
    emit: (event, payload) => sendIpcEvent(mainWindow?.webContents, event, payload)
  })
  // --- end WP3 wiring ---
  const handlers = buildAppHandlers(
    { settings: settingsStore, secrets: secretStore },
    wp1Module.handlers,
    wp2Module.handlers,
    wp3Module.handlers
  )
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
      try {
        let captureDisplay = screen.getPrimaryDisplay()
        if (process.env['LESTREAMING_TEST_NON_PRIMARY'] === '1' && mainWindow && !mainWindow.isDestroyed()) {
          const primaryId = screen.getPrimaryDisplay().id
          const alt = screen.getAllDisplays().find((d) => d.id !== primaryId && d.workArea.width >= 1024)
          if (alt) {
            captureDisplay = alt
            mainWindow.setBounds({
              x: alt.workArea.x + 60,
              y: alt.workArea.y + 60,
              width: Math.min(1280, alt.workArea.width - 120),
              height: Math.min(720, alt.workArea.height - 120)
            })
          }
        }
        const captureDir = process.env['LESTREAMING_TEST_CAPTURE_DIR']
        const ffmpegBin = process.env['LESTREAMING_FFMPEG'] || 'ffmpeg'
        const snap = async (filename: string): Promise<void> => {
          if (!captureDir) return
          const b = captureDisplay.bounds
          const sf = captureDisplay.scaleFactor || 1
          const outPath = join(captureDir, filename)
          const ddaIdx = process.env['LESTREAMING_TEST_DDA_OUTPUT']
          const ffmpegArgs =
            ddaIdx !== undefined && ddaIdx !== ''
              ? [
                  '-loglevel', 'error',
                  '-filter_complex', `ddagrab=output_idx=${ddaIdx}:framerate=1,hwdownload,format=bgra`,
                  '-frames:v', '1',
                  '-update', '1',
                  '-y',
                  outPath
                ]
              : [
                  '-loglevel', 'error',
                  '-f', 'gdigrab',
                  '-framerate', '1',
                  '-offset_x', String(Math.round(b.x * sf)),
                  '-offset_y', String(Math.round(b.y * sf)),
                  '-video_size', `${Math.round(b.width * sf)}x${Math.round(b.height * sf)}`,
                  '-i', 'desktop',
                  '-frames:v', '1',
                  '-update', '1',
                  '-y',
                  outPath
                ]
          await new Promise<void>((resolve) => {
            execFile(ffmpegBin, ffmpegArgs, (err) => {
              console.log('[WP3-TEST] Captured:', outPath, err ? `ERR: ${err.message}` : 'OK')
              resolve()
            })
          })
        }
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

        const loaded = await waitFor(
          () => session.getState().fileLoaded === true && session.getState().durationSec > 0
        )
        console.log('[WP3-TEST] Loaded:', loaded, 'state:', JSON.stringify(session.getState()))
        if (loaded) {
          await new Promise((r) => setTimeout(r, 1200))
          await session.command({ type: 'seek', positionSec: 3 })
          await new Promise((r) => setTimeout(r, 500))
          await session.command({ type: 'setVolume', volume: 75 })
          await session.command({ type: 'adjustSubDelay', deltaSec: 0.5 })
          await session.command({ type: 'setPause', paused: true })
          await new Promise((r) => setTimeout(r, 600))
          console.log(
            '[WP3-TEST] After commands:',
            JSON.stringify({
              status: session.getState().status,
              paused: session.getState().paused,
              positionSec: session.getState().positionSec,
              durationSec: session.getState().durationSec,
              volume: session.getState().volume,
              subDelay: session.getState().subDelay
            })
          )

          await snap('wp3-playing.png')

          // Verify fullscreen toggle works cleanly with transparent BaseWindow + overlay
          await session.command({ type: 'toggleFullscreen' })
          await new Promise((r) => setTimeout(r, 400))
          const winsFs = session.getWindows()
          console.log(
            '[WP3-TEST] Fullscreen on:',
            session.getState().fullscreen,
            'bounds:',
            winsFs
              ? JSON.stringify({
                  playerContent: winsFs.playerWin.getContentBounds(),
                  overlay: winsFs.overlayWin.getBounds()
                })
              : null
          )
          await session.command({ type: 'toggleFullscreen' })
          await new Promise((r) => setTimeout(r, 400))
          console.log('[WP3-TEST] Fullscreen off:', session.getState().fullscreen)

          const wins = session.getWindows()
          if (wins && !wins.playerWin.isDestroyed() && !wins.overlayWin.isDestroyed()) {
            const cur = wins.playerWin.getBounds()
            wins.playerWin.setBounds({
              x: cur.x + 80,
              y: cur.y + 50,
              width: Math.max(800, cur.width - 180),
              height: Math.max(480, cur.height - 120)
            })
            await new Promise((r) => setTimeout(r, 500))
            console.log(
              '[WP3-TEST] Bounds after move/resize:',
              JSON.stringify({
                playerContent: wins.playerWin.getContentBounds(),
                overlay: wins.overlayWin.getBounds()
              })
            )
            await snap('wp3-moved.png')
          }

          const holdMs = Number(process.env['LESTREAMING_TEST_HOLD_MS'] || '0')
          if (holdMs > 0) {
            await new Promise((r) => setTimeout(r, holdMs))
          }

          await session.command({ type: 'setPause', paused: false })
          await new Promise((r) => setTimeout(r, 400))
        }
        await session.close()
        await new Promise((r) => setTimeout(r, 600))
        console.log('[WP3-TEST] Closed. mainVisible:', mainWindow?.isVisible() ?? false)
        await snap('wp3-main.png')
      } catch (err) {
        console.error('[WP3-TEST] Error:', err)
        await session.close()
      } finally {
        if (process.env['LESTREAMING_TEST_QUIT'] === '1') {
          app.quit()
        }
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
