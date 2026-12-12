import { AsyncLocalStorage } from 'node:async_hooks'
import type { Pool, PoolClient } from 'pg'
import type { SyncCollection } from '@shared/sync'
import { DEFAULT_SETTINGS, type DeepPartial, type InstalledAddon, type SecretKey, type SecretStatus, type Settings } from '@shared/types'
import { seeds } from '@core/addons/manifests'
import type { CoreEmit } from '@core/compose'
import { blankLibrary, type LibraryData } from '@core/library/domain'
import type { SkipIntroCache } from '@core/skipintro'
import type { JsonStore } from '@core/store/jsonStore'
import { maskSecret, type SecretStore } from '@core/store/secrets'
import { deepMerge, type SettingsStore } from '@core/store/settings'
import {
  addonManifestSecretName,
  applyAddonsRecords,
  applyLibraryRecords,
  applySettingsRecords,
  diffRecords,
  type IncomingRecord,
  type RecordDiffEntry
} from '@core/sync/recordMapping'
import type { Config } from '../config'
import { transaction } from '../db'
import type { EventPublish } from '../events'
import { HttpError } from '../http'
import { decrypt, encrypt } from '../security'

interface RecordRow { collection: SyncCollection; key: string; value: unknown; deleted: boolean }
interface SecretRow { name: string; ciphertext: Buffer; iv: Buffer; tag: Buffer }

const VALID_SECRET_KEYS = new Set<string>([
  'debrid:alldebrid', 'tmdb:apiKey', 'trakt:clientSecret', 'trakt:accessToken',
  'trakt:refreshToken', 'aiostreams:encryptedPassword', 'aiostreams:password',
  'aiostreams:uuid', 'trakt:tokenExpiresAt'
])

const aad = (userId: string, name: string) => `${userId}|${name}`
const seedUrlFor = (id: string) => seeds.find((s) => s.fallback.id === id)?.url

function last4Of(value: string): string {
  const chars = Array.from(value)
  return chars.length > 4 ? chars.slice(-4).join('') : ''
}

async function upsertSecretRow(q: Pick<PoolClient, 'query'>, key: Buffer, userId: string, name: string, value: string) {
  const { ciphertext, iv, tag } = encrypt(key, aad(userId, name), value)
  await q.query(
    `INSERT INTO secrets (user_id,name,ciphertext,iv,tag,last4) VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (user_id,name) DO UPDATE SET ciphertext=excluded.ciphertext,iv=excluded.iv,tag=excluded.tag,last4=excluded.last4,updated_at=now()`,
    [userId, name, ciphertext, iv, tag, last4Of(value)]
  )
}

async function upsertDiffRecords(tx: PoolClient, userId: string, diff: RecordDiffEntry[]): Promise<number> {
  const now = Date.now()
  for (const entry of diff) {
    const json = JSON.stringify(entry.value)
    await tx.query(
      `INSERT INTO records (user_id,collection,key,value,deleted,client_updated_at) VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (user_id,collection,key) DO UPDATE SET
       value=excluded.value,deleted=excluded.deleted,version=excluded.version,client_updated_at=excluded.client_updated_at,updated_at=statement_timestamp()`,
      [userId, entry.collection, entry.key, json, entry.value === null, now]
    )
  }
  const { rows: [latest] } = await tx.query<{ version: string }>('SELECT version FROM records WHERE user_id=$1 ORDER BY version DESC LIMIT 1', [userId])
  return Number(latest?.version ?? 0)
}

export async function createUserStores(deps: {
  db: Pool
  config: Config
  userId: string
  publish?: EventPublish
  emit: CoreEmit
}) {
  const { db, config, userId, publish, emit } = deps
  const sessionContext = new AsyncLocalStorage<string>()
  const sessionId = () => sessionContext.getStore() ?? ''

  const { recordRows, secretRows } = await transaction(db, async (tx) => {
    await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY')
    const recRes = await tx.query<RecordRow>('SELECT collection, key, value, deleted FROM records WHERE user_id=$1', [userId])
    const secRes = await tx.query<SecretRow>('SELECT name, ciphertext, iv, tag FROM secrets WHERE user_id=$1', [userId])
    return { recordRows: recRes.rows, secretRows: secRes.rows }
  })

  const secretsMap = new Map<string, string>()
  for (const row of secretRows) {
    try { secretsMap.set(row.name, decrypt(config.secretsKey, aad(userId, row.name), row)) }
    catch { /* skip undecryptable row */ }
  }

  const incoming: IncomingRecord[] = recordRows.map((r) => ({ collection: r.collection, key: r.key, value: r.value, deleted: r.deleted }))
  const hasAddons = incoming.some((r) => r.collection === 'addons')
  const resolveUrl = (addonId: string) => secretsMap.get(addonManifestSecretName(addonId)) ?? seedUrlFor(addonId) ?? ''

  let settingsState: Settings = applySettingsRecords(structuredClone(DEFAULT_SETTINGS), incoming)
  let persistedSettings: Settings = structuredClone(settingsState)

  let addonsState: InstalledAddon[] | null = hasAddons ? applyAddonsRecords([], incoming, resolveUrl) : null
  let persistedAddons: InstalledAddon[] = addonsState ? structuredClone(addonsState) : []

  let libraryState: LibraryData = applyLibraryRecords(blankLibrary(), incoming)
  let persistedLibrary: LibraryData = structuredClone(libraryState)

  let disposed = false
  let disposePending = false
  let activeCount = 0
  let writeChain: Promise<void> = Promise.resolve()
  const enqueue = (task: () => Promise<void>): Promise<void> => {
    if (disposed) return Promise.reject(new HttpError(409))
    const next = writeChain.then(() => {
      if (disposed) throw new HttpError(409)
      return task()
    })
    writeChain = next.catch(() => undefined)
    return next
  }

  const runWrite = async (
    diff: RecordDiffEntry[],
    extra?: (tx: PoolClient) => Promise<void>,
    queryLatest = false
  ): Promise<number | null> => {
    if (disposed) throw new HttpError(409)
    let cursor: number | null = null
    await transaction(db, async (tx) => {
      const lock = await tx.query('SELECT id FROM users WHERE id=$1 AND NOT disabled FOR UPDATE', [userId])
      if (!lock.rowCount) throw new HttpError(401)
      if (extra) await extra(tx)
      if (diff.length > 0) cursor = await upsertDiffRecords(tx, userId, diff)
      else if (queryLatest) {
        const { rows: [latest] } = await tx.query<{ version: string }>('SELECT version FROM records WHERE user_id=$1 ORDER BY version DESC LIMIT 1', [userId])
        cursor = Number(latest?.version ?? 0)
      }
    })
    return cursor
  }

  const settingsStore: SettingsStore = {
    get: () => structuredClone(settingsState),
    update(patch: DeepPartial<Settings>): Settings {
      settingsState = deepMerge(settingsState, patch)
      return structuredClone(settingsState)
    },
    flush: () => enqueue(async () => {
      const target = structuredClone(settingsState)
      const diff = diffRecords({ settings: persistedSettings }, { settings: target })
      if (!diff.length) return
      const cursor = await runWrite(diff)
      persistedSettings = target
      if (cursor !== null) publish?.publishSync(userId, sessionId(), cursor, { fromRpc: true })
      emit('settings:changed', {})
    }),
    peekLegacyAioUuid: () => null,
    clearLegacyAioUuid: () => {}
  }

  const secretStore: SecretStore = {
    async set(key: SecretKey, value: string): Promise<SecretStatus> {
      if (!VALID_SECRET_KEYS.has(key)) throw new Error('Chiave segreta non valida')
      if (typeof value !== 'string' || value.includes('\0') || value.length > 32 * 1024) throw new Error('Valore segreto non valido')
      const trimmed = value.trim()
      if (!trimmed) {
        await this.clear(key)
        return { exists: false, masked: null }
      }
      await enqueue(async () => {
        const cursor = await runWrite([], async (tx) => {
          await upsertSecretRow(tx, config.secretsKey, userId, key, trimmed)
        }, true)
        secretsMap.set(key, trimmed)
        if (cursor !== null) publish?.publishSync(userId, sessionId(), cursor, { fromRpc: true })
      })
      return { exists: true, masked: maskSecret(trimmed) }
    },
    get: (key: SecretKey) => VALID_SECRET_KEYS.has(key) ? (secretsMap.get(key) ?? null) : null,
    has(key: SecretKey): SecretStatus {
      if (!VALID_SECRET_KEYS.has(key)) return { exists: false, masked: null }
      const plain = secretsMap.get(key)
      return plain !== undefined ? { exists: true, masked: maskSecret(plain) } : { exists: false, masked: null }
    },
    async clear(key: SecretKey): Promise<void> {
      if (!VALID_SECRET_KEYS.has(key)) throw new Error('Chiave segreta non valida')
      await enqueue(async () => {
        const cursor = await runWrite([], async (tx) => {
          await tx.query('DELETE FROM secrets WHERE user_id=$1 AND name=$2', [userId, key])
        }, true)
        secretsMap.delete(key)
        if (cursor !== null) publish?.publishSync(userId, sessionId(), cursor, { fromRpc: true })
      })
    },
    flush: async () => {}
  }

  const addonsStore: JsonStore<InstalledAddon[] | null> = {
    get: () => structuredClone(addonsState),
    set: (data) => { addonsState = structuredClone(data) },
    update: (updater) => {
      addonsState = structuredClone(updater(structuredClone(addonsState)))
      return structuredClone(addonsState)
    },
    flush: () => enqueue(async () => {
      if (addonsState === null) return
      const target = structuredClone(addonsState)
      const diff = diffRecords({ addons: persistedAddons }, { addons: target })
      const prevUrls = new Map(persistedAddons.map((a) => [a.id, a.manifestUrl]))
      const nextUrls = new Map(target.map((a) => [a.id, a.manifestUrl]))
      const upserts: Array<{ name: string; url: string }> = []
      const deletes: string[] = []
      for (const [id, url] of nextUrls) {
        const name = addonManifestSecretName(id)
        const isSeed = Boolean(url && url === seedUrlFor(id))
        if (url && !isSeed) {
          if (prevUrls.get(id) !== url) upserts.push({ name, url })
        } else if (secretsMap.has(name)) {
          deletes.push(name)
        }
      }
      for (const id of prevUrls.keys()) {
        if (!nextUrls.has(id)) {
          const name = addonManifestSecretName(id)
          if (secretsMap.has(name)) deletes.push(name)
        }
      }
      if (!diff.length && !upserts.length && !deletes.length) return
      const cursor = await runWrite(diff, async (tx) => {
        for (const { name, url } of upserts) await upsertSecretRow(tx, config.secretsKey, userId, name, url)
        for (const name of deletes) await tx.query('DELETE FROM secrets WHERE user_id=$1 AND name=$2', [userId, name])
      }, upserts.length > 0 || deletes.length > 0)
      for (const { name, url } of upserts) secretsMap.set(name, url)
      for (const name of deletes) secretsMap.delete(name)
      persistedAddons = target
      if (cursor !== null) publish?.publishSync(userId, sessionId(), cursor, { fromRpc: true })
    })
  }

  const libraryStore: JsonStore<LibraryData> = {
    get: () => structuredClone(libraryState),
    set: (data) => { libraryState = structuredClone(data) },
    update: (updater) => {
      libraryState = structuredClone(updater(structuredClone(libraryState)))
      return structuredClone(libraryState)
    },
    flush: () => enqueue(async () => {
      const target = structuredClone(libraryState)
      const diff = diffRecords({ library: persistedLibrary }, { library: target })
      if (!diff.length) return
      const cursor = await runWrite(diff)
      persistedLibrary = target
      if (cursor !== null) publish?.publishSync(userId, sessionId(), cursor, { fromRpc: true })
    })
  }

  // shortcut: in-memory per-user skipintro cache, lost on eviction/restart; upgrade to a DB cache table if persistence is needed.
  let skipIntroState: SkipIntroCache = {}
  const skipIntroStore: JsonStore<SkipIntroCache> = {
    get: () => structuredClone(skipIntroState),
    set: (data) => { skipIntroState = structuredClone(data) },
    update: (updater) => {
      skipIntroState = structuredClone(updater(structuredClone(skipIntroState)))
      return structuredClone(skipIntroState)
    },
    flush: async () => {}
  }

  return {
    settingsStore,
    secretStore,
    addonsStore,
    libraryStore,
    skipIntroStore,
    runWithSession: async <T>(sid: string, fn: () => Promise<T>): Promise<T> => {
      if (disposed || disposePending) throw new HttpError(409)
      activeCount++
      try {
        return await sessionContext.run(sid, fn)
      } finally {
        activeCount--
        if (disposePending && activeCount === 0) disposed = true
      }
    },
    flushAll: async () => {
      await settingsStore.flush()
      await addonsStore.flush()
      await libraryStore.flush()
    },
    dispose: () => {
      disposePending = true
      if (activeCount === 0) disposed = true
    },
    isDisposed: () => disposed || disposePending
  }
}
