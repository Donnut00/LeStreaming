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
import type { LeEventName, LeEvents } from '@shared/ipc'
import { createWp3Module, type Wp3Module } from './ipc/handlers/wp3'
import { registerWp3TestHarness } from './dev/wp3TestHarness'
import { withTimeout } from './player/async'
// --- end WP3 wiring ---
// --- WP2 wiring ---
import { createWp2Module } from './ipc/handlers/wp2'
import { migrateLegacyAioUuid } from './aiostreams'
// --- end WP2 wiring ---

let mainWindow: BrowserWindow | null = null
let settingsStore: SettingsStore | null = null
// --- WP3 wiring ---
let wp3Module: Wp3Module | null = null
let playerClosedForQuit = false
let quitInProgress = false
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
  // Trakt is created later (WP2); catalogs ask it lazily for a refreshed token.
  let traktToken: () => Promise<string | null> = async () => secretStore.get('trakt:accessToken')
  const wp1Module = createWp1Module({
    userDataDir,
    settings: settingsStore,
    secrets: secretStore,
    request: net.fetch,
    traktToken: () => traktToken(),
    emit: broadcast
  })
  // --- end WP1 wiring ---

  // --- WP2 wiring ---
  // WP2 modules take a global-fetch-shaped transport (they pass URL objects); route it through Chromium's stack like WP1.
  const netFetch: typeof fetch = (input, init) => net.fetch(input instanceof URL ? input.href : input, init)
  const wp2Module = createWp2Module({
    registry: wp1Module.services.registry,
    client: wp1Module.services.client,
    meta: wp1Module.services.meta,
    settings: settingsStore,
    secrets: secretStore,
    fetcher: netFetch,
    emit: broadcast
  })
  traktToken = () => wp2Module.services.trakt.getAccessToken()
  // AIOStreams uuid used to live in settings.json: move it into the secret store.
  void migrateLegacyAioUuid(settingsStore, secretStore).catch(() => { /* retried at next launch */ })
  // Torrentio is preinstalled on the first run only (a manual uninstall is respected afterwards).
  void wp2Module.services.seedTorrentio().catch(() => {
    /* offline at first start: retried at next launch */
  })
  // --- end WP2 wiring ---

  // --- WP3 wiring ---
  const testHarnessActive = !app.isPackaged && !!process.env['LESTREAMING_TEST_STREAM']
  wp3Module = createWp3Module({
    settingsStore,
    library: wp1Module.services.library,
    trakt: wp2Module.services.trakt,
    getMainWindow: () => mainWindow,
    emit: (event, payload) => {
      if (testHarnessActive && event === 'player:ended') {
        console.log('[WP3-TEST] player:ended emitted:', JSON.stringify(payload))
      }
      sendIpcEvent(mainWindow?.webContents, event, payload)
    }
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
  registerWp3TestHarness({ session: wp3Module.session, getMainWindow: () => mainWindow })
  // --- end WP3 wiring ---

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createMainWindow()
    }
  })
})

app.on('before-quit', (event) => {
  // --- WP3 wiring ---
  // Hold the quit until the player session is closed once (mpv killed first, then
  // progress/scrobble with a timeout), so no mpv.exe is ever left behind.
  if (wp3Module && !playerClosedForQuit) {
    event.preventDefault()
    if (quitInProgress) return
    quitInProgress = true
    const session = wp3Module.session
    void withTimeout(session.close(), 5000).finally(() => {
      session.killNow()
      playerClosedForQuit = true
      app.quit()
    })
    return
  }
  // --- end WP3 wiring ---
  void settingsStore?.flush()
})

// --- WP3 wiring ---
// Last-resort synchronous kill (e.g. forced exit): never leave mpv playing audio.
app.on('will-quit', () => {
  wp3Module?.session.killNow()
})
process.on('exit', () => {
  wp3Module?.session.killNow()
})
// --- end WP3 wiring ---

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
