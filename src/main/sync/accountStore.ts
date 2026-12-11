import { join } from 'node:path'
import { DEFAULT_API_URL, type AccountUser } from '@shared/account'
import type { SyncCollection } from '@shared/sync'
import { createJsonStore } from '@core/store/jsonStore'
import type { SecretCrypto } from '@core/store/secrets'

export interface AccountStoreData {
  apiUrl?: string
  encryptedToken?: string
  user: AccountUser | null
  boundUserId: string | null
  cursor: number
  versions: Record<string, number>
  lastSyncAt: number | null
}

const DEFAULT_ACCOUNT: AccountStoreData = {
  user: null,
  boundUserId: null,
  cursor: 0,
  versions: {},
  lastSyncAt: null
}

export const versionKey = (collection: SyncCollection, key: string): string => `${collection}\0${key}`

export interface AccountStore {
  getApiUrl(): string
  getToken(): string | null
  getUser(): AccountUser | null
  getBoundUserId(): string | null
  getCursor(): number
  getVersion(collection: SyncCollection, key: string): number
  getLastSyncAt(): number | null
  setSession(token: string, user: AccountUser): Promise<void>
  setUser(user: AccountUser): Promise<void>
  setCursor(cursor: number): Promise<void>
  setVersions(updates: ReadonlyArray<{ collection: SyncCollection; key: string; version: number }>): Promise<void>
  setLastSyncAt(at: number): Promise<void>
  /** Clears token+user on 401 revocation while preserving boundUserId/cursor/versions and local data. */
  clearToken(): Promise<void>
  /** Full reset on explicit logout (preserves custom apiUrl). */
  resetAccount(): Promise<void>
  flush(): Promise<void>
}

export interface AccountStoreOptions {
  userDataDir: string
  crypto: SecretCrypto
  apiUrl?: string
}

export function createAccountStore(options: AccountStoreOptions): AccountStore {
  const store = createJsonStore<AccountStoreData>({
    filePath: join(options.userDataDir, 'account.json'),
    schemaVersion: 1,
    defaults: DEFAULT_ACCOUNT,
    debounceMs: 0
  })

  return {
    getApiUrl(): string {
      const raw = options.apiUrl ?? process.env['LESTREAMING_API_URL'] ?? store.get().apiUrl ?? DEFAULT_API_URL
      return raw.trim().replace(/\/+$/, '') || DEFAULT_API_URL
    },

    getToken(): string | null {
      const cipher = store.get().encryptedToken
      if (!cipher || !options.crypto.isAvailable()) return null
      try {
        return options.crypto.decrypt(cipher)
      } catch {
        return null
      }
    },

    getUser: () => store.get().user,
    getBoundUserId: () => store.get().boundUserId,
    getCursor: () => store.get().cursor,
    getVersion: (collection, key) => store.get().versions[versionKey(collection, key)] ?? 0,
    getLastSyncAt: () => store.get().lastSyncAt,

    async setSession(token, user): Promise<void> {
      if (!options.crypto.isAvailable()) {
        throw new Error('Archivio sicuro del sistema operativo non disponibile')
      }
      const encryptedToken = options.crypto.encrypt(token)
      store.update((cur) => ({ ...cur, encryptedToken, user, boundUserId: user.id }))
      await store.flush()
    },

    async setUser(user): Promise<void> {
      store.update((cur) => ({ ...cur, user }))
      await store.flush()
    },

    async setCursor(cursor): Promise<void> {
      store.update((cur) => ({ ...cur, cursor }))
      await store.flush()
    },

    async setVersions(updates): Promise<void> {
      if (updates.length === 0) return
      store.update((cur) => {
        const versions = { ...cur.versions }
        for (const u of updates) versions[versionKey(u.collection, u.key)] = u.version
        return { ...cur, versions }
      })
      await store.flush()
    },

    async setLastSyncAt(at): Promise<void> {
      store.update((cur) => ({ ...cur, lastSyncAt: at }))
      await store.flush()
    },

    async clearToken(): Promise<void> {
      store.update((cur) => {
        const next = { ...cur, user: null }
        delete next.encryptedToken
        return next
      })
      await store.flush()
    },

    async resetAccount(): Promise<void> {
      const apiUrl = store.get().apiUrl
      store.set(apiUrl ? { ...DEFAULT_ACCOUNT, apiUrl } : { ...DEFAULT_ACCOUNT })
      await store.flush()
    },

    flush: () => store.flush()
  }
}
