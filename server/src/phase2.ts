import type { FastifyInstance } from 'fastify'
import type { Deps } from './http'

// Phase 2: replace with the authenticated LeApi registry and per-user stores.
export function registerRpc(app: FastifyInstance, _deps: Deps) {
  app.post('/api/rpc/:method', async (_request, reply) => reply.code(501).send({ error: 'not-implemented' }))
}

// Phase 2: register the renderer build on the public host only.
export function registerStaticFiles(_app: FastifyInstance) {}
