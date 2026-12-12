import { expect, test, vi } from 'vitest'
import { refreshTorrentioIfInstalled, seedTorrentioOnce } from './seed'
import { TORRENTIO_ID } from './config'

const harness = (installed: boolean, seeded: boolean) => {
  let flag = seeded
  const settings = { get: () => ({ torrentioSeeded: flag }), update: vi.fn((patch: { torrentioSeeded?: boolean }) => { flag = patch.torrentioSeeded ?? flag }), flush: vi.fn(async () => {}) }
  const registry = { list: async () => installed ? [{ id: TORRENTIO_ID }] : [] }
  return { settings, registry, install: vi.fn(async () => {}) }
}

test('seeds Torrentio once, never after a manual uninstall (core#6)', async () => {
  const first = harness(false, false)
  await seedTorrentioOnce(first)
  expect(first.install).toHaveBeenCalledTimes(1)
  expect(first.settings.update).toHaveBeenCalledWith({ torrentioSeeded: true })
  const later = harness(false, true)
  await seedTorrentioOnce(later)
  expect(later.install).not.toHaveBeenCalled()
})

test('does not mark as seeded when the install failed, so the next launch retries (core#6)', async () => {
  const offline = harness(false, false)
  offline.install.mockRejectedValue(new Error('offline'))
  await expect(seedTorrentioOnce(offline)).rejects.toThrow()
  expect(offline.settings.update).not.toHaveBeenCalled()
})

test('refreshing the debrid key only rewrites Torrentio when it is installed (core#6)', async () => {
  const removed = harness(false, true)
  await refreshTorrentioIfInstalled(removed)
  expect(removed.install).not.toHaveBeenCalled()
  const present = harness(true, true)
  await refreshTorrentioIfInstalled(present)
  expect(present.install).toHaveBeenCalledTimes(1)
})
