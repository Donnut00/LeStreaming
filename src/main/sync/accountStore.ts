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
  pendingChoice?: 'first' | 'switch'
  /** Offline copy of the profile picture, valid for `version` (AccountUser.avatarVersion). */
  avatar?: { version: number; dataUrl: string }
}

const DEFAULT_ACCOUNT: AccountStoreData = {
  user: null,
  boundUserId: null,
  cursor: 0,
  versions: {},
  lastSyncAt: null
}

export const versionKey = (collection: SyncCollection, key: string): string => `${collection}\0${key}`

type Versions = ReadonlyArray<{ collection: SyncCollection; key: string; version: number }>

function updatedVersions(previous: Record<string, number>, updates: Versions): Record<string, number> {
  const versions = { ...previous }
  for (const u of updates) {
    const id = versionKey(u.collection, u.key)
    versions[id] = Math.max(versions[id] ?? 0, u.version)
  }
  return versions
}

export interface AccountStoreOptions {
  userDataDir: string
  crypto: SecretCrypto
  apiUrl?: string
}

export function createAccountStore(options: AccountStoreOptions) {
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

    getUser(): AccountUser | null {
      const { user, avatar } = store.get()
      return user && avatar && avatar.version === (user.avatarVersion ?? 0) ? { ...user, avatarDataUrl: avatar.dataUrl } : user
    },
    getAvatarVersion: () => store.get().avatar?.version ?? 0,
    async setAvatar(avatar: AccountStoreData['avatar']): Promise<void> {
      store.update((cur) => ({ ...cur, avatar }))
      await store.flush()
    },
    getBoundUserId: () => store.get().boundUserId,
    getCursor: () => store.get().cursor,
    getVersion: (collection: SyncCollection, key: string) => store.get().versions[versionKey(collection, key)] ?? 0,
    getLastSyncAt: () => store.get().lastSyncAt,
    getPendingChoice: () => store.get().pendingChoice,

    async setSession(token: string, user: AccountUser, pendingChoice: AccountStoreData['pendingChoice']): Promise<void> {
      if (!options.crypto.isAvailable()) {
        throw new Error('Archivio sicuro del sistema operativo non disponibile')
      }
      const encryptedToken = options.crypto.encrypt(token)
      store.update((cur) => ({ ...cur, encryptedToken, user, pendingChoice, boundUserId: pendingChoice ? cur.boundUserId : user.id }))
      await store.flush()
    },

    async setUser(user: AccountUser): Promise<void> {
      store.update((cur) => ({ ...cur, user }))
      await store.flush()
    },

    async finishChoice(userId: string, cursor?: number, records: Versions = []): Promise<void> {
      store.update((cur) => ({
        ...cur,
        boundUserId: userId,
        pendingChoice: undefined,
        ...(cursor === undefined ? {} : { cursor, versions: updatedVersions({}, records), lastSyncAt: null })
      }))
      await store.flush()
    },

    async rememberRecords(updates: Versions, cursor?: number): Promise<void> {
      if (!updates.length && cursor === undefined) return
      store.update((cur) => ({ ...cur, cursor: cursor ?? cur.cursor, versions: updatedVersions(cur.versions, updates) }))
      await store.flush()
    },

    async setLastSyncAt(at: number): Promise<void> {
      store.update((cur) => ({ ...cur, lastSyncAt: at }))
      await store.flush()
    },

    async clearToken(): Promise<void> {
      store.update((cur) => {
        const next = { ...cur, user: null }
        delete next.encryptedToken
        delete next.avatar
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
