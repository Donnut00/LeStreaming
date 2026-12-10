import { join } from 'node:path'
import { app, BrowserWindow, ipcMain, safeStorage } from 'electron'
import { buildAppHandlers } from './ipc/handlers'
import { registerIpcHandlers } from './ipc/registry'
import { createElectronSafeStorageCrypto, createSecretStore } from './store/secrets'
import { createSettingsStore, type SettingsStore } from './store/settings'
import { createMainWindow } from './windows'

let mainWindow: BrowserWindow | null = null
let settingsStore: SettingsStore | null = null

app.whenReady().then(() => {
  const userDataDir = app.getPath('userData')
  settingsStore = createSettingsStore({ filePath: join(userDataDir, 'settings.json') })
  const secretStore = createSecretStore({
    filePath: join(userDataDir, 'secrets.json'),
    crypto: createElectronSafeStorageCrypto(safeStorage)
  })

  const handlers = buildAppHandlers({ settings: settingsStore, secrets: secretStore })
  registerIpcHandlers(ipcMain, handlers)

  mainWindow = createMainWindow()
  mainWindow.on('closed', () => {
    mainWindow = null
  })

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createMainWindow()
    }
  })
})

app.on('before-quit', () => {
  void settingsStore?.flush()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
