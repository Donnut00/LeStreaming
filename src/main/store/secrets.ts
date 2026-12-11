import type { SafeStorage } from 'electron'
import type { SecretCrypto } from '@core/store/secrets'

export function createElectronSafeStorageCrypto(storage: SafeStorage): SecretCrypto {
  return {
    isAvailable: () => storage.isEncryptionAvailable(),
    encrypt: (plain) => storage.encryptString(plain).toString('base64'),
    decrypt: (cipher) => storage.decryptString(Buffer.from(cipher, 'base64'))
  }
}
