import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createSecretStore, type SecretCrypto } from './secrets'

function createFakeCrypto(): SecretCrypto {
  return {
    isAvailable: () => true,
    encrypt: (plain) => Buffer.from(`enc:${plain}`, 'utf8').toString('base64'),
    decrypt: (cipher) => {
      const decoded = Buffer.from(cipher, 'base64').toString('utf8')
      if (!decoded.startsWith('enc:')) throw new Error('Bad cipher')
      return decoded.slice(4)
    }
  }
}

describe('secrets store', () => {
  let dir: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'lestreaming-secrets-'))
  })

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it('encrypts secrets on disk, masks status, and decrypts in main process', async () => {
    const filePath = join(dir, 'secrets.json')
    const crypto = createFakeCrypto()
    const store = createSecretStore({ filePath, crypto })

    expect(store.has('debrid:alldebrid')).toEqual({ exists: false, masked: null })

    const status = await store.set('debrid:alldebrid', 'ad_super_secret_1234')
    expect(status.exists).toBe(true)
    expect(status.masked).toBe('••••1234')
    expect(status.masked).not.toContain('super_secret')

    const diskContent = readFileSync(filePath, 'utf8')
    expect(diskContent).not.toContain('ad_super_secret_1234')

    expect(store.get('debrid:alldebrid')).toBe('ad_super_secret_1234')

    const reloaded = createSecretStore({ filePath, crypto })
    expect(reloaded.get('debrid:alldebrid')).toBe('ad_super_secret_1234')
    expect(reloaded.has('debrid:alldebrid')).toEqual({ exists: true, masked: '••••1234' })

    await reloaded.clear('debrid:alldebrid')
    expect(reloaded.has('debrid:alldebrid')).toEqual({ exists: false, masked: null })
    expect(reloaded.get('debrid:alldebrid')).toBeNull()
  })

  it('masks short secrets without leaking characters', async () => {
    const filePath = join(dir, 'secrets.json')
    const store = createSecretStore({ filePath, crypto: createFakeCrypto() })

    const status = await store.set('tmdb:apiKey', 'abc')
    expect(status).toEqual({ exists: true, masked: '••••' })
  })
})
