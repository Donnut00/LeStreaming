import { randomUUID } from 'node:crypto'
import { hostname } from 'node:os'
import type { AccountUser, AuthState, FirstLoginChoice, LoginInput, LoginResult, LogoutResult } from '@shared/account'
import type { LeEventName, LeEvents } from '@shared/ipc'
import type { PullResponse, PushOp, PushResponse, SecretMasked, SyncRecord, SyncStatus } from '@shared/sync'
import type { SecretCrypto } from '@core/store/secrets'
import type { RecordDiffEntry, RecordEntry } from '@core/sync/recordMapping'
import { createAccountStore } from './accountStore'
import { createOutboxStore, type OutboxItem } from './outbox'
import type { AppliedCollections, SyncedStores } from './stores'

const PUSH_DEBOUNCE_MS = 300
const PUSH_BATCH_SIZE = 100
const BACKOFF_MIN_MS = 5_000
const BACKOFF_MAX_MS = 5 * 60_000
const POLL_INTERVAL_MS = 60_000
const PULL_LIMIT = 500

class UnauthorizedError extends Error {
  constructor() {
    super('unauthorized')
  }
}

class RetryableError extends Error {
  constructor(message: string) {
    super(message)
  }
}

function itemTimestamp(entry: RecordEntry, fallback: number): number {
  const v = entry.value as Record<string, unknown> | null
  if (!v || typeof v !== 'object') return fallback
  const ts =
    entry.collection === 'watched' || entry.collection === 'history'
      ? v.watchedAt
      : entry.collection === 'progress'
        ? v.updatedAt
        : entry.collection === 'watchLater'
          ? v.addedAt
          : entry.collection === 'ratings'
            ? v.ratedAt
            : undefined
  return typeof ts === 'number' && Number.isFinite(ts) && ts > 0 ? Math.floor(ts) : fallback
}

export interface SyncEngineOptions {
  userDataDir: string
  crypto: SecretCrypto
  stores: SyncedStores
  emit<E extends LeEventName>(event: E, payload: LeEvents[E]): void
  fetcher?: typeof fetch
  apiUrl?: string
  deviceName?: string
  now?: () => number
  random?: () => number
}

export interface SyncEngine {
  authGetState(): Promise<AuthState>
  authLogin(input: LoginInput): Promise<LoginResult>
  authFirstLoginChoice(choice: FirstLoginChoice): Promise<void>
  authLogout(force?: boolean): Promise<LogoutResult>
  syncGetStatus(): SyncStatus
  syncNow(): Promise<SyncStatus>
  secretsListMasked(): Promise<SecretMasked[]>
  shouldEnqueue(): boolean
  enqueueRecordDiffs(diffs: RecordDiffEntry[]): void
  enqueueSecretChange(name: string, action: 'put' | 'delete', plainValue?: string): void
  start(): void
  stop(): void
  flush(): Promise<void>
  setFetcherForTest(fn: typeof fetch): void
}

export function createSyncEngine(options: SyncEngineOptions): SyncEngine {
  const { userDataDir, crypto, stores, emit } = options
  const now = options.now ?? Date.now
  const random = options.random ?? Math.random
  const deviceName = options.deviceName ?? hostname()
  let fetcher: typeof fetch = options.fetcher ?? fetch

  const account = createAccountStore({ userDataDir, crypto, apiUrl: options.apiUrl })
  const outbox = createOutboxStore(userDataDir, crypto)

  let status: SyncStatus = {
    phase: account.getToken() ? 'online' : 'local-only',
    pending: outbox.count(),
    lastSyncAt: account.getLastSyncAt()
  }
  let sessionVerified = false
  let pendingFirstLoginChoice = false
  let cachedServerSecretNames: Set<string> | null = null
  let backoffAttempt = 0
  let syncChain: Promise<SyncStatus> | null = null
  let debounceTimer: NodeJS.Timeout | null = null
  let backoffTimer: NodeJS.Timeout | null = null
  let pollTimer: NodeJS.Timeout | null = null
  let stopped = false

  const setStatus = (patch: Partial<SyncStatus>): SyncStatus => {
    status = {
      ...status,
      ...patch,
      pending: outbox.count()
    }
    emit('sync:status', status)
    return status
  }

  const clearTimers = (): void => {
    if (debounceTimer) { clearTimeout(debounceTimer); debounceTimer = null }
    if (backoffTimer) { clearTimeout(backoffTimer); backoffTimer = null }
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null }
  }

  const emitCollections = (changed: AppliedCollections): void => {
    if (changed.settings) emit('settings:changed', {})
    if (changed.addons) emit('addons:changed', {})
    if (changed.library) emit('library:changed', {})
  }

  const apiFetch = async (path: string, init: RequestInit = {}, auth = true): Promise<Response> => {
    const headers = new Headers(init.headers)
    if (init.body !== undefined && !headers.has('content-type')) {
      headers.set('content-type', 'application/json')
    }
    if (auth) {
      const token = account.getToken()
      if (!token) throw new UnauthorizedError()
      headers.set('authorization', `Bearer ${token}`)
    }
    let resp: Response
    try {
      resp = await fetcher(`${account.getApiUrl()}${path}`, { ...init, headers })
    } catch {
      throw new RetryableError('server-unreachable')
    }
    if (resp.status === 401 && auth) throw new UnauthorizedError()
    if (resp.status >= 500) throw new RetryableError(`http-${resp.status}`)
    return resp
  }

  const handleUnauthorized = async (): Promise<void> => {
    clearTimers()
    backoffAttempt = 0
    sessionVerified = false
    pendingFirstLoginChoice = false
    await account.clearToken()
    setStatus({ phase: 'local-only', lastError: undefined })
    emit('auth:changed', { status: 'logged-out' })
  }

  const scheduleBackoff = (): void => {
    if (stopped || backoffTimer || !account.getToken() || pendingFirstLoginChoice) return
    backoffAttempt++
    const base = Math.min(BACKOFF_MIN_MS * 2 ** (backoffAttempt - 1), BACKOFF_MAX_MS)
    // ±15% jitter capped at 5 min so retries never exceed the contract ceiling.
    const jitter = (random() * 2 - 1) * 0.15 * base
    const delay = Math.min(BACKOFF_MAX_MS, Math.max(BACKOFF_MIN_MS, Math.round(base + jitter)))
    backoffTimer = setTimeout(() => {
      backoffTimer = null
      void syncNow()
    }, delay)
  }

  const ensurePolling = (): void => {
    if (stopped || pollTimer || !account.getToken() || pendingFirstLoginChoice) return
    // shortcut: 60 s polling while online instead of desktop SSE; upgrade to fetch-based SSE stream if sub-minute cross-device latency is needed.
    pollTimer = setInterval(() => {
      if (!stopped && account.getToken() && !pendingFirstLoginChoice && status.phase !== 'syncing') {
        void syncNow()
      }
    }, POLL_INTERVAL_MS)
  }

  const scheduleDebouncedPush = (): void => {
    if (stopped || !account.getToken() || pendingFirstLoginChoice) return
    if (debounceTimer) clearTimeout(debounceTimer)
    debounceTimer = setTimeout(() => {
      debounceTimer = null
      void syncNow()
    }, PUSH_DEBOUNCE_MS)
  }

  const fetchAndApplyPlainSecrets = async (): Promise<Record<string, string>> => {
    const resp = await apiFetch('/secrets/plain')
    if (!resp.ok) throw new RetryableError(`http-${resp.status}`)
    const plain = (await resp.json()) as Record<string, string>
    const addonsUpdated = await stores.applyRemoteSecrets(plain)
    if (addonsUpdated) emit('addons:changed', {})
    return plain
  }

  const pushOutbox = async (): Promise<AppliedCollections> => {
    const superseded: SyncRecord[] = []
    while (true) {
      const items = outbox.list()
      if (items.length === 0) break

      const first = items[0]
      if (first.kind === 'secret') {
        outbox.markInFlight([first.id])
        try {
          const encoded = encodeURIComponent(first.name)
          if (first.action === 'put') {
            const plain = outbox.decryptSecret(first)
            if (plain === null) {
              await outbox.removeByIds(new Set([first.id]))
              continue
            }
            const resp = await apiFetch(`/secrets/${encoded}`, {
              method: 'PUT',
              body: JSON.stringify({ value: plain })
            })
            if (!resp.ok) throw new RetryableError(`http-${resp.status}`)
          } else {
            const resp = await apiFetch(`/secrets/${encoded}`, { method: 'DELETE' })
            if (!resp.ok && resp.status !== 404) throw new RetryableError(`http-${resp.status}`)
          }
          await outbox.removeByIds(new Set([first.id]))
        } finally {
          outbox.clearInFlight()
        }
        continue
      }

      // Collect consecutive record ops up to PUSH_BATCH_SIZE to preserve strict order with secrets.
      const batch: Extract<OutboxItem, { kind: 'record' }>[] = []
      for (const item of items) {
        if (item.kind !== 'record' || batch.length >= PUSH_BATCH_SIZE) break
        batch.push(item)
      }
      const batchIds = batch.map((b) => b.op.opId)
      outbox.markInFlight(batchIds)
      try {
        const resp = await apiFetch('/sync/push', {
          method: 'POST',
          body: JSON.stringify({ ops: batch.map((b) => b.op) })
        })
        if (!resp.ok) throw new RetryableError(`http-${resp.status}`)
        const data = (await resp.json()) as PushResponse
        const versionUpdates = data.results.map((r) => ({
          collection: r.record.collection,
          key: r.record.key,
          version: r.record.version
        }))
        await account.setVersions(versionUpdates)
        for (const r of data.results) {
          if (r.status === 'superseded') superseded.push(r.record)
        }
        await outbox.removeByIds(new Set(batchIds))
      } finally {
        outbox.clearInFlight()
      }
    }

    if (superseded.length > 0) {
      return stores.applyRemoteRecords(superseded)
    }
    return { settings: false, addons: false, library: false }
  }

  const pullRemote = async (): Promise<AppliedCollections> => {
    let cursor = account.getCursor()
    let more = true
    const combined: AppliedCollections = { settings: false, addons: false, library: false }

    while (more) {
      const resp = await apiFetch(`/sync/pull?since=${cursor}&limit=${PULL_LIMIT}`)
      if (!resp.ok) throw new RetryableError(`http-${resp.status}`)
      const data = (await resp.json()) as PullResponse
      if (data.records.length > 0) {
        let remoteSecrets: Record<string, string> | undefined
        if (data.records.some((r) => r.collection === 'addons' && !r.deleted)) {
          remoteSecrets = await fetchAndApplyPlainSecrets()
        }
        const applied = await stores.applyRemoteRecords(data.records, remoteSecrets)
        combined.settings ||= applied.settings
        combined.addons ||= applied.addons
        combined.library ||= applied.library
        await account.setVersions(
          data.records.map((r) => ({ collection: r.collection, key: r.key, version: r.version }))
        )
      }
      cursor = data.cursor
      await account.setCursor(cursor)
      more = data.more
    }
    return combined
  }

  const runSync = async (): Promise<SyncStatus> => {
    if (!account.getToken() || pendingFirstLoginChoice) {
      return setStatus({ phase: account.getToken() ? 'online' : 'local-only' })
    }
    if (backoffTimer) { clearTimeout(backoffTimer); backoffTimer = null }
    setStatus({ phase: 'syncing', lastError: undefined })
    try {
      const pushedChanges = await pushOutbox()
      const pulledChanges = outbox.count() === 0
        ? await pullRemote()
        : { settings: false, addons: false, library: false }
      emitCollections({
        settings: pushedChanges.settings || pulledChanges.settings,
        addons: pushedChanges.addons || pulledChanges.addons,
        library: pushedChanges.library || pulledChanges.library
      })
      sessionVerified = true
      backoffAttempt = 0
      const at = now()
      await account.setLastSyncAt(at)
      ensurePolling()
      return setStatus({ phase: 'online', lastSyncAt: at, lastError: undefined })
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        await handleUnauthorized()
        return status
      }
      if (pollTimer) { clearInterval(pollTimer); pollTimer = null }
      const msg = err instanceof Error ? err.message : 'sync-failed'
      setStatus({ phase: 'offline', lastError: msg })
      scheduleBackoff()
      return status
    }
  }

  const syncNow = (): Promise<SyncStatus> => {
    if (syncChain) return syncChain
    syncChain = runSync().finally(() => {
      syncChain = null
    })
    return syncChain
  }

  const shouldEnqueue = (): boolean => Boolean(account.getToken()) && !pendingFirstLoginChoice

  const enqueueRecordDiffs = (diffs: RecordDiffEntry[]): void => {
    if (!shouldEnqueue() || diffs.length === 0) return
    const ts = Math.floor(now())
    for (const diff of diffs) {
      const op: PushOp = {
        opId: randomUUID(),
        collection: diff.collection,
        key: diff.key,
        value: diff.value,
        baseVersion: account.getVersion(diff.collection, diff.key),
        clientUpdatedAt: ts
      }
      outbox.enqueueRecord(op, { coalesce: diff.collection === 'progress' })
    }
    setStatus({})
    scheduleDebouncedPush()
  }

  const enqueueSecretChange = (name: string, action: 'put' | 'delete', plainValue?: string): void => {
    if (!shouldEnqueue()) return
    outbox.enqueueSecret(name, action, plainValue)
    setStatus({})
    scheduleDebouncedPush()
  }

  return {
    async authGetState(): Promise<AuthState> {
      const token = account.getToken()
      const user = account.getUser()
      if (!token || !user) return { status: 'logged-out' }
      if (sessionVerified) {
        return { status: 'logged-in', user, offline: status.phase === 'offline' }
      }
      try {
        const resp = await apiFetch('/auth/me')
        if (!resp.ok) throw new RetryableError(`http-${resp.status}`)
        const data = (await resp.json()) as { user: AccountUser }
        sessionVerified = true
        await account.setUser(data.user)
        return { status: 'logged-in', user: data.user, offline: false }
      } catch (err) {
        if (err instanceof UnauthorizedError) {
          await handleUnauthorized()
          return { status: 'logged-out' }
        }
        setStatus({ phase: 'offline', lastError: 'server-unreachable' })
        scheduleBackoff()
        return { status: 'logged-in', user, offline: true }
      }
    },

    async authLogin(input: LoginInput): Promise<LoginResult> {
      let resp: Response
      try {
        resp = await apiFetch(
          '/auth/login',
          {
            method: 'POST',
            body: JSON.stringify({
              username: input.username,
              password: input.password,
              client: 'desktop',
              deviceName
            })
          },
          false
        )
      } catch {
        return { ok: false, error: 'server-unreachable' }
      }
      if (resp.status === 429) return { ok: false, error: 'locked' }
      if (resp.status === 403) return { ok: false, error: 'disabled' }
      if (resp.status === 401 || resp.status === 400) return { ok: false, error: 'invalid-credentials' }
      if (!resp.ok) return { ok: false, error: 'server-unreachable' }

      const data = (await resp.json()) as { user: AccountUser; accountIsEmpty: boolean; token?: string }
      if (!data.token) return { ok: false, error: 'server-unreachable' }

      const previousBoundUserId = account.getBoundUserId()
      const hasLocalData = previousBoundUserId === null && stores.hasLocalUserData()

      if (previousBoundUserId !== null && previousBoundUserId !== data.user.id) {
        // Different account on this PC: clear previous account's local state.
        await outbox.clear()
        await account.resetAccount()
        await stores.resetToDefaults()
      }

      await account.setSession(data.token, data.user)
      sessionVerified = true
      pendingFirstLoginChoice = hasLocalData

      const plainSecrets = await fetchAndApplyPlainSecrets().catch(() => ({}))
      cachedServerSecretNames = new Set(Object.keys(plainSecrets))

      emit('auth:changed', { status: 'logged-in', user: data.user, offline: false })
      setStatus({ phase: 'online', lastError: undefined })

      if (!hasLocalData) {
        void syncNow()
      }

      return {
        ok: true,
        user: data.user,
        hasLocalData,
        accountIsEmpty: Boolean(data.accountIsEmpty)
      }
    },

    async authFirstLoginChoice(choice: FirstLoginChoice): Promise<void> {
      pendingFirstLoginChoice = false
      if (choice === 'upload-local') {
        const fallbackTs = Math.floor(now())
        const localRecords = stores.snapshotRecords()
        for (const rec of localRecords) {
          outbox.enqueueRecord({
            opId: randomUUID(),
            collection: rec.collection,
            key: rec.key,
            value: rec.value,
            baseVersion: account.getVersion(rec.collection, rec.key),
            clientUpdatedAt: itemTimestamp(rec, fallbackTs)
          })
        }
        const serverSecretNames =
          cachedServerSecretNames ??
          new Set(Object.keys(await fetchAndApplyPlainSecrets().catch(() => ({}))))
        const localSecrets = stores.snapshotSecrets()
        for (const [name, value] of Object.entries(localSecrets)) {
          if (!serverSecretNames.has(name) && value) {
            outbox.enqueueSecret(name, 'put', value)
          }
        }
        cachedServerSecretNames = null
        await outbox.flush()
        await syncNow()
        return
      }

      // 'use-account': wipe local stores and pull everything from the server.
      cachedServerSecretNames = null
      await outbox.clear()
      await account.setCursor(0)
      await stores.resetToDefaults()
      await fetchAndApplyPlainSecrets().catch(() => undefined)
      await syncNow()
      emit('settings:changed', {})
      emit('addons:changed', {})
      emit('library:changed', {})
    },

    async authLogout(force = false): Promise<LogoutResult> {
      const pending = outbox.count()
      if (pending > 0 && !force) return { ok: false, pending }

      clearTimers()
      backoffAttempt = 0
      sessionVerified = false
      pendingFirstLoginChoice = false
      cachedServerSecretNames = null

      if (account.getToken()) {
        await apiFetch('/auth/logout', { method: 'POST' }).catch(() => undefined)
      }
      await outbox.clear()
      await account.resetAccount()
      await stores.resetToDefaults()
      setStatus({ phase: 'local-only', lastSyncAt: null, lastError: undefined })
      emit('auth:changed', { status: 'logged-out' })
      emit('settings:changed', {})
      emit('addons:changed', {})
      emit('library:changed', {})
      return { ok: true }
    },

    syncGetStatus: () => ({ ...status, pending: outbox.count() }),
    syncNow,

    async secretsListMasked(): Promise<SecretMasked[]> {
      if (account.getToken()) {
        try {
          const resp = await apiFetch('/secrets')
          if (resp.ok) return (await resp.json()) as SecretMasked[]
        } catch (err) {
          if (err instanceof UnauthorizedError) {
            await handleUnauthorized()
            return []
          }
        }
      }
      return stores.listLocalSecretsMasked()
    },

    shouldEnqueue,
    enqueueRecordDiffs,
    enqueueSecretChange,

    start() {
      stopped = false
      if (account.getToken()) void syncNow()
    },

    stop() {
      stopped = true
      clearTimers()
    },

    async flush() {
      await Promise.all([outbox.flush(), account.flush()])
    },

    setFetcherForTest(fn) {
      fetcher = fn
    }
  }
}
