import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { createSyncedStores } from './stores'

it('preserves the local download directory on remote replacement', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sync-download-'))
  try {
    const stores = createSyncedStores({
      userDataDir: dir,
      crypto: { isAvailable: () => true, encrypt: (s) => s, decrypt: (s) => s },
      shouldEnqueue: () => false,
      onLocalChange: () => {}
    })
    stores.settings.update({ downloadDir: '/local/downloads' })
    await stores.applyRemoteRecords([{ collection: 'settings', key: 'downloadDir', value: '/remote' }], undefined, true)
    expect(stores.settings.get().downloadDir).toBe('/local/downloads')
    expect(stores.snapshotRecords().some((r) => r.key === 'downloadDir')).toBe(false)
    await stores.flush()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
