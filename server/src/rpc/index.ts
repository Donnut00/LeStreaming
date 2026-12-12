import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { LE_API_METHODS } from '@shared/ipc'
import { DEFAULT_SETTINGS } from '@shared/types'
import { AIOSTREAMS_ALLOWED_ORIGINS } from '@core/aiostreams'
import { createCoreServices, createLeApiHandlers, type CoreLeApiHandlers, type CoreServices } from '@core/compose'
import { userSession } from '../auth'
import type { EventPublish } from '../events'
import { HttpError, type Deps } from '../http'
import { createUserStores } from './stores'

const MAX_LRU_USERS = 50
const IDLE_TTL_MS = 10 * 60_000
const MAX_RPC_BODY_BYTES = 1024 * 1024
const ALLOWED_AIOSTREAMS_ORIGINS = [...new Set([DEFAULT_SETTINGS.aiostreams.instance, ...AIOSTREAMS_ALLOWED_ORIGINS])]

const EXCLUDED_METHODS = new Set<string>([
  'playerOpen', 'playerCommand', 'playerClose', 'playerGetSession',
  'dialogsOpenFile', 'addonsOpenTorrentioConfigurator',
  'addonsProvisionAioStreams', 'addonsImportKeysFromAioMetadata', 'addonsFindAioStreamsExport',
  'authGetState', 'authLogin', 'authFirstLoginChoice', 'authLogout',
  'syncGetStatus', 'syncNow', 'secretsListMasked'
])

export const RPC_ALLOWED_METHODS = new Set<string>(LE_API_METHODS.filter((m) => !EXCLUDED_METHODS.has(m)))

const rpcBodySchema = z.object({ args: z.array(z.unknown()).max(32) })

interface UserContext {
  services: CoreServices
  handlers: CoreLeApiHandlers
  runWithSession: <T>(sid: string, fn: () => Promise<T>) => Promise<T>
  flushAll: () => Promise<void>
  dispose: () => void
  isDisposed: () => boolean
}

function isInternalError(error: unknown): boolean {
  if (!(error instanceof Error)) return true
  if (error instanceof TypeError || error instanceof ReferenceError || error instanceof RangeError || error instanceof EvalError || error instanceof URIError) return true
  const pg = error as Error & { code?: string; severity?: string }
  return Boolean(pg.code || pg.severity)
}

export function registerRpcRoutes(app: FastifyInstance, deps: Deps, publish?: EventPublish) {
  const cache = new Map<string, { ctx: UserContext; lastUsed: number }>()
  const inflight = new Map<string, Promise<UserContext>>()
  const generations = new Map<string, number>()

  const evict = (userId: string) => {
    const entry = cache.get(userId)
    if (!entry) return
    cache.delete(userId)
    entry.ctx.dispose()
  }

  const pruneExpired = (now: number) => {
    for (const [uid, entry] of cache) {
      if (now - entry.lastUsed > IDLE_TTL_MS) evict(uid)
    }
  }

  const invalidate = (userId: string) => {
    generations.set(userId, (generations.get(userId) ?? 0) + 1)
    evict(userId)
  }

  const unsubscribe = publish?.onInvalidate(invalidate)
  app.addHook('onClose', async () => {
    unsubscribe?.()
    for (const uid of [...cache.keys()]) invalidate(uid)
    inflight.clear()
  })

  async function getUserContext(userId: string): Promise<UserContext> {
    for (;;) {
      const now = Date.now()
      const existing = cache.get(userId)
      if (existing) {
        if (!existing.ctx.isDisposed() && now - existing.lastUsed <= IDLE_TTL_MS) {
          cache.delete(userId)
          existing.lastUsed = now
          cache.set(userId, existing)
          return existing.ctx
        }
        evict(userId)
      }

      const pending = inflight.get(userId)
      if (pending) {
        const ctx = await pending
        if (!ctx.isDisposed()) return ctx
        continue
      }

      const gen = generations.get(userId) ?? 0
      let load!: Promise<UserContext>
      load = (async (): Promise<UserContext> => {
        try {
          const stores = await createUserStores({
            db: deps.db,
            config: deps.config,
            userId,
            publish,
            emit: (event, payload) => { publish?.emit(userId, event, payload) }
          })
          const services = createCoreServices({
            settingsStore: stores.settingsStore,
            secretStore: stores.secretStore,
            addonsStore: stores.addonsStore,
            libraryStore: stores.libraryStore,
            skipIntroStore: stores.skipIntroStore,
            allowPrivateNetwork: false,
            allowedAioStreamsOrigins: ALLOWED_AIOSTREAMS_ORIGINS,
            emit: (event, payload) => { publish?.emit(userId, event, payload) }
          })
          const handlers = createLeApiHandlers(services)
          const ctx: UserContext = {
            services,
            handlers,
            runWithSession: stores.runWithSession,
            flushAll: stores.flushAll,
            dispose: stores.dispose,
            isDisposed: stores.isDisposed
          }
          if ((generations.get(userId) ?? 0) === gen) {
            const ts = Date.now()
            pruneExpired(ts)
            evict(userId)
            if (cache.size >= MAX_LRU_USERS) {
              const oldest = cache.keys().next().value
              if (oldest !== undefined) evict(oldest)
            }
            cache.set(userId, { ctx, lastUsed: ts })
          } else {
            ctx.dispose()
          }
          return ctx
        } finally {
          if (inflight.get(userId) === load) inflight.delete(userId)
        }
      })()

      inflight.set(userId, load)
      const ctx = await load
      if (!ctx.isDisposed()) return ctx
    }
  }

  app.post<{ Params: { method: string } }>('/api/rpc/:method', { bodyLimit: MAX_RPC_BODY_BYTES }, async (request, reply) => {
    const session = await userSession(deps, request, reply)
    if (session.client !== 'web') throw new HttpError(403)

    const { method } = request.params
    if (!RPC_ALLOWED_METHODS.has(method)) {
      return reply.code(400).send({ error: 'Metodo non consentito' })
    }

    const parsed = rpcBodySchema.safeParse(request.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Richiesta non valida' })
    }

    const ctx = await getUserContext(session.user.id)
    const fn = ctx.handlers[method as keyof CoreLeApiHandlers] as (...args: unknown[]) => Promise<unknown>
    try {
      const result = await ctx.runWithSession(session.id, async () => {
        const out = await fn(...parsed.data.args)
        await ctx.flushAll()
        return out
      })
      if (typeof result === 'string') return reply.code(200).type('application/json; charset=utf-8').send(JSON.stringify(result))
      return reply.code(200).send(result === undefined ? null : result)
    } catch (error) {
      if (error instanceof HttpError) throw error
      const status = isInternalError(error) ? 500 : 400
      if (status === 500) {
        console.error('RPC call failed')
        return reply.code(500).send({ error: 'Errore interno del server' })
      }
      const rawMessage = error instanceof Error && error.message ? error.message : 'Si è verificato un errore'
      const redact = await ctx.services.redactor.current().catch(() => null)
      return reply.code(400).send({ error: redact ? redact(rawMessage) : rawMessage })
    }
  })
}
