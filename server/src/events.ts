import { PassThrough } from 'node:stream'
import type { FastifyInstance } from 'fastify'
import { userSession } from './auth'
import { HttpError, type Deps } from './http'

// shortcut: in-memory pub/sub, single instance; use a shared bus before scaling out.
export function registerEvents(app: FastifyInstance, deps: Deps) {
  const users = new Map<string, Set<{ sessionId: string; send: (cursor: number) => void; close: () => void }>>()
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
    async function flush() {
      if (pending || connection.destroyed) return
      pending = true
      try {
        const active = await deps.db.query(`SELECT 1 FROM sessions s JOIN users u ON u.id=s.user_id
          WHERE s.id=$1 AND s.user_id=$2 AND s.expires_at>now() AND NOT u.disabled`, [id, user.id])
        if (!active.rowCount) return close()
        const frame = cursor ? `event: sync:changed\ndata: ${JSON.stringify({ cursor })}\n\n` : ': keep-alive\n\n'
        cursor = 0
        if (!stream.write(frame)) close()
      } catch { close() } finally { pending = false }
    }
    const socket = { sessionId: id, send: (value: number) => { cursor = Math.max(cursor, value); void flush() }, close }
    const timer = setInterval(() => { void flush() }, 15_000)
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
  return (userId: string, sessionId: string, cursor: number) => {
    for (const socket of users.get(userId) ?? []) if (socket.sessionId !== sessionId) socket.send(cursor)
  }
}
