import cookie from '@fastify/cookie'
import Fastify, { type FastifyInstance, type FastifyReply } from 'fastify'
import type { Pool } from 'pg'
import { registerAdmin } from './admin'
import { registerAdminStatic } from './admin-static'
import { registerAuth } from './auth'
import { registerAvatar } from './avatar'
import type { Config } from './config'
import { housekeeping } from './db'
import { registerEvents } from './events'
import { csrf, HttpError } from './http'
import { registerRpc, registerStaticFiles } from './phase2'
import { registerSecrets } from './secrets'
import { hashPassword, randomToken, WEB_COOKIE, ADMIN_COOKIE } from './security'
import { registerSync } from './sync'

const headers = {
  'content-security-policy': "default-src 'self'; img-src 'self' https: data:; media-src https: blob:; connect-src 'self'; frame-ancestors 'none'",
  'strict-transport-security': 'max-age=31536000',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'cache-control': 'no-store'
}
const errors: Record<number, string> = {
  400: 'bad-request', 401: 'invalid-credentials', 403: 'forbidden', 404: 'not-found',
  409: 'conflict', 413: 'payload-too-large', 415: 'unsupported-media-type', 429: 'too-many-requests', 500: 'internal-error'
}
function reject(reply: FastifyReply, status: number) {
  return reply.code(status).send({ error: errors[status] })
}

export function createApp(db: Pool, config: Config) {
  const app = Fastify({ frameworkErrors: (_error, _request, reply) => reject(reply.headers(headers), 400) })
  const publicHost = new URL(config.publicOrigin).host
  const adminHost = new URL(config.adminOrigin).host
  const deps = { db, config }
  const dummyHash = hashPassword(randomToken())
  app.addHook('onReady', async () => { await dummyHash })
  app.addHook('onRequest', async (_request, reply) => { reply.headers(headers) })
  app.setErrorHandler((error: Error & { code?: string; statusCode?: number }, _request, reply) => {
    const status = (error.code === '23505' ? 409 : error.code?.startsWith('22') ? 400 : error.statusCode) ?? 500
    if (!errors[status] || status === 500) console.error('Request failed')
    return reject(reply, errors[status] ? status : 500)
  })
  app.setNotFoundHandler((_request, reply) => reject(reply, 404))
  app.get('/api/health', async () => ({ ok: true }))
  void app.register(cookie, { hook: 'onRequest' })

  void app.register(async publicApp => {
    publicApp.addHook('onRequest', async request => {
      if (request.headers.host?.toLowerCase() !== publicHost) throw new HttpError(404)
      if (request.cookies[WEB_COOKIE]) csrf(request, config.publicOrigin)
    })
    const prune = registerAuth(publicApp, deps, dummyHash)
    pruneEachMinute(publicApp, registerAvatar(publicApp, deps))
    const publish = registerEvents(publicApp, deps)
    registerSync(publicApp, deps, publish)
    registerSecrets(publicApp, deps, publish.invalidate)
    registerRpc(publicApp, deps, publish)
    registerStaticFiles(publicApp)
    pruneEachMinute(publicApp, prune)
  })

  void app.register(async adminApp => {
    adminApp.addHook('onRequest', async request => {
      if (request.headers.host?.toLowerCase() !== adminHost) throw new HttpError(404)
      // Login audits CSRF failures itself.
      if (request.cookies[ADMIN_COOKIE] && request.routeOptions.url !== '/admin-api/login') csrf(request, config.adminOrigin)
    })
    registerAdminStatic(adminApp, adminHost)
    pruneEachMinute(adminApp, registerAdmin(adminApp, deps, dummyHash))
  })

  const timer = setInterval(() => {
    void housekeeping(db).catch(() => console.error('Database housekeeping failed'))
  }, 3_600_000).unref()
  app.addHook('onClose', async () => { clearInterval(timer) })
  return app
}

function pruneEachMinute(app: FastifyInstance, prune: () => void) {
  const timer = setInterval(prune, 60_000).unref()
  app.addHook('onClose', async () => { clearInterval(timer) })
}
