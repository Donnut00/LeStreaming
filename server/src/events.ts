import { PassThrough } from 'node:stream'
import type { FastifyInstance } from 'fastify'
import { userSession } from './auth'
import { HttpError, type Deps } from './http'

export type EventPublish = ((userId: string, sessionId: string, cursor: number) => void) & {
  emit(userId: string, event: string, payload: unknown): void
  publishSync(userId: string, sessionId: string, cursor: number, opts?: { fromRpc?: boolean }): void
  onInvalidate(cb: (userId: string) => void): () => void
  invalidate(userId: string): void
}

const MAX_QUEUED_EVENTS = 256
const MAX_SSE_PER_USER = 5

// shortcut: in-memory pub/sub, single instance; use a shared bus before scaling out.
export function registerEvents(app: FastifyInstance, deps: Deps): EventPublish {
  const users = new Map<string, Set<{ sessionId: string; sendSync: (cursor: number) => void; sendEvent: (event: string, data: unknown) => void; close: () => void }>>()
  const invalidators = new Set<(userId: string) => void>()

  app.get('/api/events', { exposeHeadRoute: false }, async (request, reply) => {
    const { user, id, client } = await userSession(deps, request, reply)
    if (client !== 'web') throw new HttpError(403)
    const sockets = users.get(user.id) ?? new Set()
    users.set(user.id, sockets)
    const connection = reply.raw
    const stream = new PassThrough()
    function close() {
      if (!connection.destroyed) connection.destroy()
    }
    let pending = false
    let cursor = 0
    const queue: Array<{ event: string; data: unknown }> = []
    async function flush(keepAlive = false) {
      if (pending || connection.destroyed) return
      if (!keepAlive && !cursor && !queue.length) return
      pending = true
      try {
        if (cursor || queue.length) {
          const active = await deps.db.query(`SELECT 1 FROM sessions s JOIN users u ON u.id=s.user_id
            WHERE s.id=$1 AND s.user_id=$2 AND s.expires_at>now() AND s.created_at+interval '90 days'>now() AND NOT u.disabled`, [id, user.id])
          if (!active.rowCount) return close()
        }
        while (!connection.destroyed && (cursor || queue.length || keepAlive)) {
          if (cursor) {
            const c = cursor
            cursor = 0
            if (!stream.write(`event: sync:changed\ndata: ${JSON.stringify({ cursor: c })}\n\n`)) return close()
          } else if (queue.length) {
            const next = queue.shift()!
            if (!stream.write(`event: ${next.event}\ndata: ${JSON.stringify(next.data)}\n\n`)) return close()
          } else if (keepAlive) {
            keepAlive = false
            if (!stream.write(': keep-alive\n\n')) return close()
          }
        }
      } catch { close() } finally { pending = false }
    }
    const socket = {
      sessionId: id,
      sendSync: (value: number) => { cursor = Math.max(cursor, value); void flush() },
      sendEvent: (event: string, data: unknown) => {
        if (queue.length >= MAX_QUEUED_EVENTS) return close()
        queue.push({ event, data })
        void flush()
      },
      close
    }
    const timer = setInterval(() => { void flush(true) }, 15_000)
    while (sockets.size >= MAX_SSE_PER_USER) {
      const oldest = sockets.values().next().value
      if (!oldest) break
      sockets.delete(oldest)
      oldest.close()
    }
    sockets.add(socket)
    connection.once('close', () => {
      clearInterval(timer)
      stream.destroy()
      sockets.delete(socket)
      if (!sockets.size) users.delete(user.id)
    })
    stream.write(': connected\n\n')
    return reply.type('text/event-stream; charset=utf-8').header('cache-control', 'no-store, no-transform')
      .header('x-accel-buffering', 'no').send(stream)
  })
  app.addHook('preClose', async () => {
    for (const sockets of users.values()) for (const socket of sockets) socket.close()
  })

  const invalidate = (userId: string) => {
    for (const cb of invalidators) cb(userId)
  }
  const publishSync = (userId: string, sessionId: string, cursor: number, opts?: { fromRpc?: boolean }) => {
    if (!opts?.fromRpc) invalidate(userId)
    for (const socket of users.get(userId) ?? []) if (socket.sessionId !== sessionId) socket.sendSync(cursor)
  }
  const publish = ((userId: string, sessionId: string, cursor: number) => {
    publishSync(userId, sessionId, cursor)
  }) as EventPublish
  publish.emit = (userId: string, event: string, payload: unknown) => {
    for (const socket of users.get(userId) ?? []) socket.sendEvent(event, payload)
  }
  publish.publishSync = publishSync
  publish.onInvalidate = (cb: (userId: string) => void) => {
    invalidators.add(cb)
    return () => { invalidators.delete(cb) }
  }
  publish.invalidate = invalidate
  return publish
}
