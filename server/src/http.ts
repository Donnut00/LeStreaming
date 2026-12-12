import type { FastifyRequest } from 'fastify'
import type { Pool } from 'pg'
import type { z } from 'zod'
import type { Config } from './config'
import { clientIp } from './security'

export interface Deps { db: Pool; config: Config }

export class HttpError extends Error {
  constructor(readonly statusCode: number) { super('Request rejected') }
}

export function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input)
  if (!result.success) throw new HttpError(400)
  return result.data
}

export function csrf(request: FastifyRequest, origin: string) {
  const header = request.headers.origin
  if (header !== undefined && header !== origin) throw new HttpError(403)
  if (request.method !== 'GET' && request.method !== 'HEAD' &&
      (header !== origin || request.headers['x-lestreaming'] !== '1')) throw new HttpError(403)
}

export function userAgent(request: FastifyRequest) {
  return (request.headers['user-agent'] ?? '').slice(0, 512).replace(/\0/g, '')
}

export async function access(db: Pick<Pool, 'query'>, request: FastifyRequest, kind: 'user' | 'admin', username: string, action: string, success: boolean, trustedCidrs?: readonly string[]) {
  await db.query('INSERT INTO access_log (actor_kind,username_attempted,ip,action,success) VALUES ($1,$2,$3,$4,$5)',
    [kind, username, clientIp(request, trustedCidrs), action, success])
}
