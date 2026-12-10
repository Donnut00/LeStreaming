import type { SafeStorage } from 'electron'
import type { SecretKey, SecretStatus } from '@shared/types'
import { createJsonStore } from './jsonStore'

export interface SecretCrypto {
  isAvailable(): boolean
  encrypt(plain: string): string
  decrypt(cipher: string): string
}

export function createElectronSafeStorageCrypto(storage: SafeStorage): SecretCrypto {
  return {
    isAvailable: () => storage.isEncryptionAvailable(),
    encrypt: (plain) => storage.encryptString(plain).toString('base64'),
    decrypt: (cipher) => storage.decryptString(Buffer.from(cipher, 'base64'))
  }
}

export interface SecretStore {
  set(key: SecretKey, value: string): Promise<SecretStatus>
  /** Main-process only. Never return plaintext secrets over IPC. */
  get(key: SecretKey): string | null
  has(key: SecretKey): SecretStatus
  clear(key: SecretKey): Promise<void>
  flush(): Promise<void>
}

export interface SecretStoreOptions {
  filePath: string
  crypto: SecretCrypto
}

type SecretMap = Partial<Record<SecretKey, string>>

export function maskSecret(value: string): string {
  if (value.length < 8) return '••••'
  return `••••${value.slice(-4)}`
}

export function createSecretStore(options: SecretStoreOptions): SecretStore {
  const store = createJsonStore<SecretMap>({
    filePath: options.filePath,
    schemaVersion: 1,
    defaults: {},
    debounceMs: 0
  })

  const decryptEntry = (key: SecretKey): string | null => {
    const cipher = store.get()[key]
    if (!cipher) return null
    if (!options.crypto.isAvailable()) return null
    try {
      return options.crypto.decrypt(cipher)
    } catch {
      return null
    }
  }

  return {
    async set(key: SecretKey, value: string): Promise<SecretStatus> {
      if (!options.crypto.isAvailable()) {
        throw new Error('Archivio sicuro del sistema operativo non disponibile')
      }
      const trimmed = value.trim()
      if (!trimmed) {
        await this.clear(key)
        return { exists: false, masked: null }
      }
      const cipher = options.crypto.encrypt(trimmed)
      store.update((current) => ({ ...current, [key]: cipher }))
      await store.flush()
      return { exists: true, masked: maskSecret(trimmed) }
    },

    get(key: SecretKey): string | null {
      return decryptEntry(key)
    },

    has(key: SecretKey): SecretStatus {
      const plain = decryptEntry(key)
      if (plain === null) return { exists: false, masked: null }
      return { exists: true, masked: maskSecret(plain) }
    },

    async clear(key: SecretKey): Promise<void> {
      store.update((current) => {
        const next = { ...current }
        delete next[key]
        return next
      })
      await store.flush()
    },

    flush: () => store.flush()
  }
}
