import { randomUUID } from 'node:crypto'
import { hostname } from 'node:os'
import { passwordChangeError, type AccountActionResult, type AccountUser, type AuthState, FirstLoginChoice, LoginInput, LoginResult, LogoutResult } from '@shared/account'
import { it } from '@shared/i18n/it'
import type { LeEventName, LeEvents } from '@shared/ipc'
import type { PullResponse, PushOp, PushResponse, SecretMasked, SyncRecord, SyncStatus } from '@shared/sync'
import type { SecretCrypto } from '@core/store/secrets'
import { addonManifestSecretName, type RecordDiffEntry, type RecordEntry } from '@core/sync/recordMapping'
import { createAccountStore, versionKey } from './accountStore'
import { createOutboxStore, outboxItemId, type OutboxItem, type SecretChange } from './outbox'
import { parseAddonManifestSecret, type AppliedCollections, type SyncedStores } from './stores'

const PUSH_DEBOUNCE_MS = 300
const PUSH_BATCH_SIZE = 100
const BACKOFF_MIN_MS = 5_000
const BACKOFF_MAX_MS = 5 * 60_000
const POLL_INTERVAL_MS = 60_000
const PULL_LIMIT = 500

class UnauthorizedError extends Error {}
const NEEDS_INTERNET = 'Serve la connessione a internet'
const SERVER_UNAVAILABLE = 'Il server non risponde, riprova più tardi'
const TOO_MANY = 'Troppi tentativi: riprova tra qualche minuto'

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

type Choice = 'first' | 'switch'
type DesktopAuthState = AuthState & { pendingChoice?: Choice }
type DesktopLoginResult = LoginResult & { pendingChoice?: Choice }

export interface SyncEngine {
  authGetState(): Promise<DesktopAuthState>
  authLogin(input: LoginInput): Promise<DesktopLoginResult>
  authFirstLoginChoice(choice: FirstLoginChoice): Promise<void>
  authLogout(force?: boolean): Promise<LogoutResult>
  accountSetAvatar(bytes: Uint8Array, mime: string): Promise<AccountActionResult>
  accountRemoveAvatar(): Promise<AccountActionResult>
  accountChangePassword(current: string, next: string, confirm: string): Promise<AccountActionResult>
  syncGetStatus(): SyncStatus
  syncNow(): Promise<SyncStatus>
  secretsListMasked(): Promise<SecretMasked[]>
  shouldEnqueue(): boolean
  enqueueLocalChange(diffs: RecordDiffEntry[], secrets?: SecretChange[]): void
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
  let generation = 0
  let profileSeq = 0
  let requests = new AbortController()
  let changingAccount = false
  let choosing = false
  let backoffAttempt = 0
  let syncChain: Promise<SyncStatus> | null = null
  let debounceTimer: NodeJS.Timeout | null = null
  let backoffTimer: NodeJS.Timeout | null = null
  let pollTimer: NodeJS.Timeout | null = null
  let stopped = false
  let recoveryNeeded = outbox.count() > 0
  let recovery: Promise<AppliedCollections> | undefined

  const setStatus = (patch: Partial<SyncStatus>): SyncStatus => {
    status = { ...status, ...patch, pending: outbox.count() }
    emit('sync:status', status)
    return status
  }

  const clearTimers = (): void => {
    if (debounceTimer) { clearTimeout(debounceTimer); debounceTimer = null }
    if (backoffTimer) { clearTimeout(backoffTimer); backoffTimer = null }
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null }
  }

  const invalidateSession = (): number => {
    requests.abort()
    requests = new AbortController()
    clearTimers()
    backoffAttempt = 0
    sessionVerified = false
    syncChain = null
    return ++generation
  }

  const checkSession = (g: number): void => {
    if (g !== generation) throw new Error('session-changed')
  }

  const emitCollections = (changed: AppliedCollections): void => {
    if (changed.settings) emit('settings:changed', {})
    if (changed.addons) emit('addons:changed', {})
    if (changed.library) emit('library:changed', {})
  }

  const authState = (user: AccountUser, offline: boolean): DesktopAuthState => {
    const pendingChoice = account.getPendingChoice()
    return { status: 'logged-in', user, offline, ...(pendingChoice ? { pendingChoice } : {}) }
  }

  const apiFetch = async (g: number, path: string, init: RequestInit = {}, auth = true): Promise<Response> => {
    checkSession(g)
    const headers = new Headers(init.headers)
    if (init.body !== undefined && !headers.has('content-type')) headers.set('content-type', 'application/json')
    if (auth) {
      const token = account.getToken()
      if (!token) throw new UnauthorizedError()
      headers.set('authorization', `Bearer ${token}`)
    }
    let resp: Response
    try {
      resp = await fetcher(`${account.getApiUrl()}${path}`, { ...init, headers, signal: requests.signal })
    } catch {
      throw new Error('server-unreachable')
    }
    checkSession(g)
    if (resp.status === 401 && auth) throw new UnauthorizedError()
    if (resp.status >= 500) throw new Error(`http-${resp.status}`)
    return resp
  }

  const getJson = async <T>(g: number, path: string, init?: RequestInit): Promise<T> => {
    const resp = await apiFetch(g, path, init)
    if (!resp.ok) throw new Error(`http-${resp.status}`)
    const body = await resp.json() as T
    checkSession(g)
    return body
  }

  /** Re-reads the profile; downloads the avatar only when its version changed (works across devices). */
  const refreshProfile = async (g: number): Promise<void> => {
    const seq = ++profileSeq
    const { user } = await getJson<{ user: AccountUser }>(g, '/auth/me')
    if (seq !== profileSeq) return
    const before = account.getUser()
    if (user.id !== before?.id) throw new UnauthorizedError()
    const version = user.avatarVersion ?? 0
    let avatar: { version: number; dataUrl: string } | undefined
    if (version && version !== account.getAvatarVersion()) {
      const resp = await apiFetch(g, '/account/avatar')
      if (resp.ok) avatar = { version, dataUrl: `data:image/webp;base64,${Buffer.from(await resp.arrayBuffer()).toString('base64')}` }
    }
    checkSession(g)
    if (seq !== profileSeq) return
    await account.setUser(user)
    if (avatar || (!version && account.getAvatarVersion())) await account.setAvatar(avatar)
    checkSession(g)
    const next = account.getUser()
    if (JSON.stringify(before) !== JSON.stringify(next)) emit('auth:changed', authState(next!, false))
  }

  /** Online-only account call: maps failures to Italian messages, never queues. */
  const accountCall = async (path: string, init: RequestInit, errors: Record<string, string>, refresh: boolean): Promise<AccountActionResult> => {
    const g = generation
    if (!account.getToken() || changingAccount) return { ok: false, error: NEEDS_INTERNET }
    try {
      const resp = await apiFetch(g, path, init)
      if (!resp.ok) {
        const code = ((await resp.json().catch(() => ({}))) as { error?: string }).error ?? ''
        return { ok: false, error: errors[code] ?? errors[`http-${resp.status}`] ?? 'Operazione non riuscita. Riprova tra poco.' }
      }
      if (refresh) await refreshProfile(g).catch(() => undefined)
      return { ok: true }
    } catch (err) {
      if (err instanceof UnauthorizedError) { await handleUnauthorized(g); return { ok: false, error: it.account.sessionEnded } }
      if (err instanceof Error && err.message === 'server-unreachable') return { ok: false, error: NEEDS_INTERNET }
      return { ok: false, error: SERVER_UNAVAILABLE }
    }
  }

  const handleUnauthorized = async (g: number): Promise<void> => {
    if (g !== generation) return
    const revoked = invalidateSession()
    await account.clearToken()
    if (revoked !== generation) return
    setStatus({ phase: 'local-only', lastError: undefined })
    emit('auth:changed', { status: 'logged-out' })
  }

  const canSync = (): boolean => !stopped && !changingAccount && !!account.getToken() && !account.getPendingChoice()

  const scheduleBackoff = (): void => {
    if (backoffTimer || !canSync()) return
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
    if (pollTimer || !canSync()) return
    // shortcut: 60 s polling while online instead of desktop SSE; upgrade if sub-minute sync is needed.
    pollTimer = setInterval(() => { void syncNow() }, POLL_INTERVAL_MS)
  }

  const scheduleDebouncedPush = (): void => {
    if (!canSync()) return
    if (debounceTimer) clearTimeout(debounceTimer)
    debounceTimer = setTimeout(() => {
      debounceTimer = null
      void syncNow()
    }, PUSH_DEBOUNCE_MS)
  }

  const recover = (): Promise<AppliedCollections> | undefined => {
    if (!recoveryNeeded || account.getPendingChoice() || !account.getBoundUserId()) return
    recovery ??= (async () => {
      const records: PushOp[] = []
      const secrets = new Map<string, string | null>()
      for (const item of outbox.list()) {
        if (item.kind === 'record') records.push(item.op)
        else {
          const { name, value } = outbox.readSecret(item)
          secrets.set(name, value)
        }
      }
      const changed = await stores.applyRemoteRecords(records, secrets)
      recoveryNeeded = false
      return changed
    })().finally(() => { recovery = undefined })
    return recovery
  }

  const protections = (acknowledging?: ReadonlySet<string>) => {
    const records = new Set<string>()
    const secrets = new Set<string>()
    for (const item of outbox.list()) {
      if (acknowledging?.has(outboxItemId(item))) continue
      if (item.kind === 'secret') secrets.add(item.name)
      else records.add(versionKey(item.op.collection, item.op.key))
    }
    return {
      record: (r: SyncRecord) => records.has(versionKey(r.collection, r.key)) ||
        (r.collection === 'addons' && secrets.has(addonManifestSecretName(r.key))),
      secret(name: string) {
        const addonId = parseAddonManifestSecret(name)
        return secrets.has(name) || (addonId !== null && records.has(versionKey('addons', addonId)))
      }
    }
  }

  type ReportChanges = (changed: AppliedCollections) => void

  const pushOutbox = async (g: number, report: ReportChanges): Promise<void> => {
    while (outbox.count()) {
      const items = outbox.list()
      const first = items[0]
      const batch: Extract<OutboxItem, { kind: 'record' }>[] = []
      for (const item of items) {
        if (item.kind !== 'record' || batch.length >= PUSH_BATCH_SIZE) break
        batch.push(item)
      }
      const ids = new Set(first.kind === 'secret' ? [first.id] : batch.map(({ op }) => op.opId))
      outbox.markInFlight(ids)
      try {
        // Never acknowledge the journal before the corresponding local store writes are durable.
        await stores.flush()
        checkSession(g)
        if (first.kind === 'secret') {
          const { name, value } = outbox.readSecret(first)
          const resp = await apiFetch(g, `/secrets/${encodeURIComponent(name)}`, value === null
            ? { method: 'DELETE' }
            : { method: 'PUT', body: JSON.stringify({ value }) })
          checkSession(g)
          if (!resp.ok && !(value === null && resp.status === 404)) throw new Error(`http-${resp.status}`)
        } else {
          const data = await getJson<PushResponse>(g, '/sync/push', {
            method: 'POST', body: JSON.stringify({ ops: batch.map(({ op }) => op) })
          })
          checkSession(g)
          const byId = new Map(data.results.map((r) => [r.opId, r]))
          const latest = new Map<string, PushResponse['results'][number]>()
          for (const { op } of batch) {
            const result = byId.get(op.opId)
            if (!result || result.record.collection !== op.collection || result.record.key !== op.key) throw new Error('invalid-push-response')
            latest.set(versionKey(op.collection, op.key), result)
          }
          const protectedKeys = protections(ids)
          const winners = [...latest.values()].filter((r) => r.status !== 'applied' && !protectedKeys.record(r.record))
          if (winners.length) {
            const changed = await stores.applyRemoteRecords(winners.map((r) => r.record))
            checkSession(g)
            report(changed)
          }
          await account.rememberRecords([...latest.values()].map((r) => r.record))
          checkSession(g)
        }
        outbox.removeByIds(ids)
      } finally {
        outbox.release(ids)
      }
    }
  }

  const plainSecrets = async (g: number): Promise<Map<string, string | null>> => {
    const data = await getJson<unknown>(g, '/secrets/plain')
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('invalid-secrets-response')
    const entries = Object.entries(data)
    if (entries.some(([, value]) => typeof value !== 'string')) throw new Error('invalid-secrets-response')
    return new Map(entries as [string, string][])
  }

  const pullPage = async (g: number, cursor: number): Promise<PullResponse> => {
    const page = await getJson<PullResponse>(g, `/sync/pull?since=${cursor}&limit=${PULL_LIMIT}`)
    if (!page || !Array.isArray(page.records) || !Number.isSafeInteger(page.cursor) || page.cursor < cursor ||
        typeof page.more !== 'boolean' || (page.more && page.cursor === cursor) ||
        page.records.some((r) => !r || typeof r.collection !== 'string' || typeof r.key !== 'string' ||
          typeof r.deleted !== 'boolean' || !Number.isSafeInteger(r.version) || r.version <= cursor || r.version > page.cursor)) {
      throw new Error('invalid-pull-response')
    }
    return page
  }

  const pullRemote = async (g: number, report: ReportChanges): Promise<void> => {
    let cursor = account.getCursor()
    const plain = await plainSecrets(g)
    let more = true
    while (more) {
      const page = await pullPage(g, cursor)
      checkSession(g)
      const protectedKeys = protections()
      const records = page.records.filter((r) => !protectedKeys.record(r))
      const names = new Set(plain.keys())
      const remoteAddonIds = new Set(records.filter((r) => r.collection === 'addons').map((r) => r.key))
      for (const name of Object.keys(stores.snapshotSecrets())) {
        const addonId = parseAddonManifestSecret(name)
        if (!addonId || remoteAddonIds.has(addonId) || account.getVersion('addons', addonId)) names.add(name)
      }
      const changes = new Map([...names].filter((name) => !protectedKeys.secret(name)).map((name) => [name, plain.get(name) ?? null]))
      const changed = await stores.applyRemoteRecords(records, changes)
      checkSession(g)
      report(changed)
      // A skipped record may have no corresponding record push (e.g. an addon URL edit).
      if (records.length !== page.records.length) return
      cursor = page.cursor
      await account.rememberRecords(records, cursor)
      more = page.more
    }
  }

  const runSync = async (g: number): Promise<SyncStatus> => {
    if (!canSync()) return status
    if (backoffTimer) { clearTimeout(backoffTimer); backoffTimer = null }
    setStatus({ phase: 'syncing', lastError: undefined })
    const combined: AppliedCollections = { settings: false, addons: false, library: false }
    const report: ReportChanges = (changed) => {
      combined.settings ||= changed.settings
      combined.addons ||= changed.addons
      combined.library ||= changed.library
    }
    try {
      const replaying = recover()
      if (replaying) {
        report(await replaying)
        checkSession(g)
      }
      await pushOutbox(g, report)
      checkSession(g)
      if (!outbox.count()) await pullRemote(g, report)
      checkSession(g)
      await refreshProfile(g).catch((err) => { if (err instanceof UnauthorizedError) throw err })
      checkSession(g)
      sessionVerified = true
      backoffAttempt = 0
      const at = now()
      await account.setLastSyncAt(at)
      checkSession(g)
      ensurePolling()
      if (outbox.count()) scheduleDebouncedPush()
      return setStatus({ phase: 'online', lastSyncAt: at, lastError: undefined })
    } catch (err) {
      if (g !== generation) return status
      if (err instanceof UnauthorizedError) {
        await handleUnauthorized(g)
        return status
      }
      if (pollTimer) { clearInterval(pollTimer); pollTimer = null }
      setStatus({ phase: 'offline', lastError: err instanceof Error ? err.message : 'sync-failed' })
      scheduleBackoff()
      return status
    } finally {
      if (g === generation) emitCollections(combined)
    }
  }

  function syncNow(): Promise<SyncStatus> {
    if (!syncChain) {
      const g = generation
      syncChain = runSync(g).finally(() => { if (g === generation) syncChain = null })
    }
    return syncChain
  }

  const shouldEnqueue = (): boolean => {
    if (changingAccount) throw new Error('Cambio account in corso')
    return !!account.getBoundUserId()
  }

  const makeOp = (entry: RecordEntry, timestamp: number): PushOp => ({
    opId: randomUUID(), collection: entry.collection, key: entry.key, value: entry.value,
    baseVersion: account.getVersion(entry.collection, entry.key), clientUpdatedAt: timestamp
  })

  void recover()?.catch(() => undefined)

  return {
    async authGetState(): Promise<DesktopAuthState> {
      const g = generation
      const user = account.getUser()
      if (!account.getToken() || !user || changingAccount) return { status: 'logged-out' }
      if (sessionVerified) return authState(user, status.phase === 'offline')
      try {
        await refreshProfile(g)
        sessionVerified = true
        return authState(account.getUser()!, false)
      } catch (err) {
        if (g !== generation) {
          const active = account.getUser()
          return active && account.getToken() && !changingAccount ? authState(active, status.phase === 'offline') : { status: 'logged-out' }
        }
        if (err instanceof UnauthorizedError) {
          await handleUnauthorized(g)
          return { status: 'logged-out' }
        }
        setStatus({ phase: 'offline', lastError: 'server-unreachable' })
        scheduleBackoff()
        return authState(user, true)
      }
    },

    async authLogin(input: LoginInput): Promise<DesktopLoginResult> {
      const g = generation
      const failed = { ok: false, error: 'server-unreachable' } as const
      if (changingAccount) return failed
      let data: { user: AccountUser; accountIsEmpty: boolean; token?: string }
      try {
        const resp = await apiFetch(g, '/auth/login', {
          method: 'POST', body: JSON.stringify({ username: input.username, password: input.password, client: 'desktop', deviceName })
        }, false)
        if (resp.status === 429) return { ok: false, error: 'locked' }
        if (resp.status === 403) return { ok: false, error: 'disabled' }
        if (resp.status === 401 || resp.status === 400) return { ok: false, error: 'invalid-credentials' }
        if (!resp.ok) return failed
        data = await resp.json() as typeof data
        checkSession(g)
      } catch { return failed }
      if (!data.token || changingAccount) return failed
      const bound = account.getBoundUserId()
      const pendingChoice = bound === null
        ? account.getPendingChoice() === 'first' || stores.hasLocalUserData() ? 'first' : undefined
        : bound !== data.user.id ? 'switch' : undefined
      invalidateSession()
      changingAccount = true
      try {
        await account.setSession(data.token, data.user, pendingChoice)
      } finally { changingAccount = false }
      sessionVerified = true
      emit('auth:changed', authState(data.user, false))
      setStatus({ phase: 'online', lastError: undefined })
      if (!pendingChoice) void syncNow()
      return { ok: true, user: data.user, hasLocalData: !!pendingChoice, accountIsEmpty: Boolean(data.accountIsEmpty),
        ...(pendingChoice ? { pendingChoice } : {}) }
    },

    async authFirstLoginChoice(choice: FirstLoginChoice): Promise<void> {
      const pending = account.getPendingChoice()
      const user = account.getUser()
      if (!user || !account.getToken() || !pending || choosing || changingAccount ||
          (choice !== 'use-account' && (choice !== 'upload-local' || pending !== 'first'))) throw new Error('Scelta non disponibile')
      let g = generation
      choosing = true
      try {
        if (choice === 'upload-local') {
          const ts = Math.floor(now())
          outbox.enqueue(stores.snapshotRecords().map((rec) => makeOp(rec, itemTimestamp(rec, ts))),
            Object.entries(stores.snapshotSecrets()).map(([name, value]) => ({ name, value })))
          await account.finishChoice(user.id)
          checkSession(g)
          await syncNow()
        } else {
          const records: SyncRecord[] = []
          let cursor = 0
          let page: PullResponse
          do {
            page = await pullPage(g, cursor)
            records.push(...page.records)
            cursor = page.cursor
          } while (page.more)
          const secrets = await plainSecrets(g)
          checkSession(g)
          if (changingAccount) throw new Error('Cambio account in corso')
          g = invalidateSession()
          changingAccount = true
          try {
            const changed = await stores.applyRemoteRecords(records, secrets, true)
            checkSession(g)
            outbox.clear()
            recoveryNeeded = false
            await account.finishChoice(user.id, cursor, records)
            checkSession(g)
            sessionVerified = true
            emitCollections(changed)
          } finally { changingAccount = false }
          ensurePolling()
          setStatus({ phase: 'online', lastSyncAt: account.getLastSyncAt(), lastError: undefined })
          void refreshProfile(g).catch(() => undefined)
        }
        checkSession(g)
      } catch (err) {
        if (err instanceof UnauthorizedError) await handleUnauthorized(g)
        throw err
      } finally { choosing = false }
    },

    async authLogout(force = false): Promise<LogoutResult> {
      const pending = outbox.count()
      if (changingAccount || (pending > 0 && !force)) return { ok: false, pending }
      const token = account.getToken()
      const g = invalidateSession()
      const revoke = token ? apiFetch(g, '/auth/logout', {
        method: 'POST', headers: { authorization: `Bearer ${token}` }
      }, false).catch(() => undefined) : undefined
      changingAccount = true
      try {
        const changed = await stores.applyRemoteRecords([], undefined, true)
        outbox.clear()
        recoveryNeeded = false
        await account.resetAccount()
        setStatus({ phase: 'local-only', lastSyncAt: null, lastError: undefined })
        emit('auth:changed', { status: 'logged-out' })
        emitCollections(changed)
      } finally { changingAccount = false }
      await revoke
      return { ok: true }
    },

    accountSetAvatar: (bytes, mime) => accountCall('/account/avatar', { method: 'PUT', body: bytes as BodyInit, headers: { 'content-type': mime } },
      { 'http-413': 'L’immagine è troppo grande (massimo 5 MB)', 'http-415': 'Scegli un’immagine JPG, PNG o WebP', 'http-400': 'Questa immagine non si può usare', 'http-429': TOO_MANY }, true),
    accountRemoveAvatar: () => accountCall('/account/avatar', { method: 'DELETE' }, {}, true),
    async accountChangePassword(current, next, confirm) {
      const invalid = passwordChangeError(current, next, confirm)
      if (invalid) return { ok: false, error: invalid }
      return accountCall('/auth/password', { method: 'POST', body: JSON.stringify({ currentPassword: current, newPassword: next }) },
        { 'current-password-wrong': 'Password attuale errata', 'same-password': 'La nuova password deve essere diversa da quella attuale', 'http-429': TOO_MANY }, false)
    },

    syncGetStatus: () => ({ ...status, pending: outbox.count() }),
    syncNow,

    async secretsListMasked(): Promise<SecretMasked[]> {
      const g = generation
      if (account.getToken() && !account.getPendingChoice() && !changingAccount) {
        try {
          const masked = await getJson<SecretMasked[]>(g, '/secrets')
          checkSession(g)
          return masked
        } catch (err) {
          if (g !== generation) return []
          if (err instanceof UnauthorizedError) {
            await handleUnauthorized(g)
            return []
          }
        }
      }
      return stores.listLocalSecretsMasked()
    },

    shouldEnqueue,
    enqueueLocalChange(diffs, secrets = []) {
      if (!diffs.length && !secrets.length) return
      const ts = Math.floor(now())
      outbox.enqueue(diffs.map((diff) => makeOp(diff, ts)), secrets)
      setStatus({})
      scheduleDebouncedPush()
    },

    start() {
      stopped = false
      if (canSync()) void syncNow()
    },

    stop() {
      stopped = true
      invalidateSession()
    },

    flush: () => account.flush(),

    setFetcherForTest(fn) {
      fetcher = fn
    }
  }
}
