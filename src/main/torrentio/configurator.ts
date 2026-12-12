import { BrowserWindow } from 'electron'
import type { InstalledAddon, TorrentioConfig } from '@shared/types'
import { parseTorrentioKey, parseTorrentioUrl, TORRENTIO_ORIGIN } from '@core/torrentio/config'

export function openTorrentioConfigurator(save: (config: TorrentioConfig) => Promise<InstalledAddon>, onKey?: (key: string) => Promise<void>): Promise<InstalledAddon | null> {
  const parent = BrowserWindow.getFocusedWindow() ?? undefined
  const window = new BrowserWindow({ width: 1100, height: 800, parent, title: 'Configuratore Torrentio', webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true } })
  return new Promise((resolve, reject) => {
    let captured = false
    const capture = (url: string): void => {
      const config = parseTorrentioUrl(url)
      if (!config || captured) return
      captured = true
      const key = parseTorrentioKey(url)
      void (key && onKey ? onKey(key).then(() => save(config)) : save(config)).then(resolve, reject).finally(() => { if (!window.isDestroyed()) window.close() })
    }
    const navigate = (event: { preventDefault(): void }, url: string): void => {
      if (url === `${TORRENTIO_ORIGIN}/configure` || url === `${TORRENTIO_ORIGIN}/configure/`) return
      event.preventDefault()
      capture(url)
    }
    window.webContents.on('will-navigate', navigate)
    window.webContents.on('will-redirect', navigate)
    window.webContents.setWindowOpenHandler(({ url }) => {
      capture(url)
      return { action: 'deny' }
    })
    window.once('closed', () => { if (!captured) resolve(null) })
    void window.loadURL(`${TORRENTIO_ORIGIN}/configure`).catch(() => {
      if (!window.isDestroyed() && !captured) {
        reject(new Error('Impossibile aprire il configuratore Torrentio'))
        window.close()
      }
    })
  })
}
