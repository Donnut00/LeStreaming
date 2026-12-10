import { EventEmitter } from 'node:events'
import { expect, test, vi } from 'vitest'
import type { InstalledAddon } from '@shared/types'

const mocks = vi.hoisted(() => ({ windows: [] as unknown[], parent: { marker: 'focused' } }))
class FakeWindow extends EventEmitter {
  webContents = Object.assign(new EventEmitter(), { setWindowOpenHandler: (handler: typeof this.openHandler) => { this.openHandler = handler } })
  openHandler?: (params: { url: string }) => { action: string }
  destroyed = false
  loadURL = vi.fn(async (_url: string) => {})
  static getFocusedWindow() { return mocks.parent }
  constructor(public options: unknown) { super(); mocks.windows.push(this) }
  isDestroyed() { return this.destroyed }
  close() { this.destroyed = true; this.emit('closed') }
}
vi.mock('electron', () => ({ BrowserWindow: FakeWindow }))
const { openTorrentioConfigurator } = await import('./configurator')

const example: InstalledAddon = { id: 'torrentio', manifestUrl: '', manifest: { id: 'torrentio', name: 'Torrentio', version: '1', types: ['movie'], catalogs: [], resources: ['stream'] }, configurable: true, enabled: true, kind: 'stremio', order: 0 }

test('blocks foreign navigation and captures official configured manifest from a popup', async () => {
  const save = vi.fn(async () => example)
  const capture = openTorrentioConfigurator(save)
  const window = mocks.windows.at(-1) as FakeWindow
  const event = { preventDefault: vi.fn() }
  expect(window.options).toMatchObject({ width: 1100, height: 800, parent: mocks.parent, webPreferences: { sandbox: true } })
  expect(window.loadURL).toHaveBeenCalledWith('https://torrentio.strem.fun/configure')
  window.webContents.emit('will-navigate', event, 'https://other.invalid/manifest.json')
  expect(event.preventDefault).toHaveBeenCalledOnce()
  expect(save).not.toHaveBeenCalled()
  expect(window.openHandler?.({ url: 'stremio://torrentio.strem.fun/language=italian|sort=seeders/manifest.json' })).toEqual({ action: 'deny' })
  expect(save).toHaveBeenCalledOnce()
  expect(save).toHaveBeenCalledWith(expect.objectContaining({ languages: ['italian'], sort: 'seeders' }))
  await expect(capture).resolves.toBe(example)
  expect(window.isDestroyed()).toBe(true)
})

test('returns null when the user closes without saving', async () => {
  const save = vi.fn(async () => example)
  const capture = openTorrentioConfigurator(save)
  ;(mocks.windows.at(-1) as FakeWindow).close()
  await expect(capture).resolves.toBeNull()
  expect(save).not.toHaveBeenCalled()
})

test('hands a key typed into the official page to onKey before saving (core#16)', async () => {
  const order: string[] = []
  const save = vi.fn(async () => { order.push('save'); return example })
  const onKey = vi.fn(async () => { order.push('key') })
  const capture = openTorrentioConfigurator(save, onKey)
  const window = mocks.windows.at(-1) as FakeWindow
  window.openHandler?.({ url: 'stremio://torrentio.strem.fun/language=italian|alldebrid=ABC123/manifest.json' })
  await capture
  expect(onKey).toHaveBeenCalledWith('ABC123')
  expect(order).toEqual(['key', 'save'])
  expect(JSON.stringify(save.mock.calls)).not.toContain('ABC123')
})
