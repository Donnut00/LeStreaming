import { join } from 'node:path'
import { redactWith } from '@core/redact'
import { createDownloadHandlers } from './ipc/handlers/downloads'
import { app, BrowserWindow, ipcMain, powerMonitor, safeStorage } from 'electron'
import { buildAppHandlers } from './ipc/handlers'
import { createAccountHandlers } from './ipc/handlers/account'
import { registerIpcHandlers, sendIpcEvent } from './ipc/registry'
import type { SettingsStore } from '@core/store/settings'
import { createElectronSafeStorageCrypto } from './store/secrets'
import { createSyncEngine, type SyncEngine } from './sync/engine'
import { createSyncedStores, SECRET_KEYS } from './sync/stores'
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
import { migrateLegacyAioUuid } from '@core/aiostreams'
// --- end WP2 wiring ---

let mainWindow: BrowserWindow | null = null
let settingsStore: SettingsStore | null = null
// --- WP3 wiring ---
let wp3Module: Wp3Module | null = null
// --- end WP3 wiring ---
let quitInProgress = false
let quitReady = false
// Every persistent store registers here so the single before-quit handler can flush them all.
const storeFlushers: Array<() => Promise<void>> = []

app.whenReady().then(() => {
  const userDataDir = app.getPath('userData')
  const crypto = createElectronSafeStorageCrypto(safeStorage)
  const netFetch: typeof fetch = (input, init) => net.fetch(input instanceof URL ? input.href : input, init)

  const broadcast: <E extends LeEventName>(event: E, payload: LeEvents[E]) => void = (event, payload) => {
    for (const window of BrowserWindow.getAllWindows()) sendIpcEvent(window.webContents, event, payload)
  }

  let syncEngine: SyncEngine | null = null
  const syncedStores = createSyncedStores({
    userDataDir,
    crypto,
    shouldEnqueue: () => syncEngine?.shouldEnqueue() ?? false,
    onLocalChange: (diffs, secrets) => syncEngine?.enqueueLocalChange(diffs, secrets)
  })
  syncEngine = createSyncEngine({
    userDataDir,
    crypto,
    stores: syncedStores,
    fetcher: netFetch,
    emit: broadcast
  })
  settingsStore = syncedStores.settings
  const secretStore = syncedStores.secrets

  storeFlushers.push(() => { syncEngine?.stop(); return syncEngine ? syncEngine.flush() : Promise.resolve() }, () => syncedStores.flush())

  // --- WP1 wiring ---
  // Trakt is created later (WP2); catalogs ask it lazily for a refreshed token.
  let traktToken: () => Promise<string | null> = async () => secretStore.get('trakt:accessToken')
  const wp1Module = createWp1Module({
    userDataDir,
    settings: settingsStore,
    secrets: secretStore,
    request: net.fetch,
    crypto,
    addonsStore: syncedStores.addonsStore,
    libraryStore: syncedStores.libraryStore,
    traktToken: () => traktToken(),
    emit: broadcast
  })
  storeFlushers.push(() => wp1Module.services.library.flush(), () => wp1Module.services.registry.flush())
  // --- end WP1 wiring ---

  // --- WP2 wiring ---
  const wp2Module = createWp2Module({
    registry: wp1Module.services.registry,
    client: wp1Module.services.client,
    meta: wp1Module.services.meta,
    settings: settingsStore,
    secrets: secretStore,
    fetcher: netFetch,
    redactor: wp1Module.services.redactor,
    emit: broadcast
  })
  traktToken = () => wp2Module.services.trakt.getAccessToken()
  // AIOStreams uuid used to live in settings.json: move it into the secret store.
  void migrateLegacyAioUuid(settingsStore, secretStore).catch(() => { /* retried at next launch */ })
  // Background ElfHosted -> midnightignite migration when export config is available.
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
  const downloads = createDownloadHandlers({
    settings: settingsStore,
    openLocalPlayer: wp3Module.session.open,
    findStreams: wp2Module.services.streamsFind,
    defaultDir: join(app.getPath('downloads'), 'LeStreaming'),
    sendEvent: (event, payload) => sendIpcEvent(mainWindow?.webContents, event, payload),
    redact: (text) => redactWith(SECRET_KEYS.flatMap((key) => secretStore.get(key) ?? []))(text)
  })
  storeFlushers.push(async () => downloads.dispose())
  const handlers = buildAppHandlers(
    { settings: settingsStore, secrets: secretStore },
    downloads.handlers,
    createAccountHandlers(syncEngine),
    wp1Module.handlers,
    wp2Module.handlers,
    wp3Module.handlers
  )
  registerIpcHandlers(ipcMain, handlers, wp1Module.services.redactor)

  powerMonitor.on('resume', () => {
    void syncEngine?.syncNow()
  })
  syncEngine.start()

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

// ONE before-quit handler: hold the quit, close the player (mpv killed first, then progress/scrobble
// with a timeout, so no mpv.exe is ever left behind), then flush every store, then quit for real.
app.on('before-quit', (event) => {
  if (quitReady) return
  event.preventDefault()
  if (quitInProgress) return
  quitInProgress = true
  void (async () => {
    // --- WP3 wiring ---
    const session = wp3Module?.session
    if (session) await withTimeout(session.close(), 5000)
    session?.killNow()
    // --- end WP3 wiring ---
    await withTimeout(Promise.allSettled(storeFlushers.map((flush) => flush())), 5000)
  })().finally(() => {
    quitReady = true
    app.quit()
  })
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
