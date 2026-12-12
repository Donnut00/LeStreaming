import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import type { AccountUser } from '../../src/shared/account'
import { transaction } from './db'
import { access, HttpError, parse, type Deps, userAgent } from './http'
import { WEB_AGE, WEB_COOKIE, clientIp, cookieFlags, hashPassword, loginLimits, passwordSchema, randomToken, text, tokenHash, tokenSchema, usernameSchema, verifyPassword } from './security'

const DESKTOP_AGE = 180 * 24 * 60 * 60
const WEB_MAX_AGE = 90 * 24 * 60 * 60
const DESKTOP_MAX_AGE = 365 * 24 * 60 * 60
const passwordBody = z.object({ currentPassword: passwordSchema, newPassword: z.string().min(6).max(256) })
const loginBody = z.object({ username: usernameSchema, password: passwordSchema,
  client: z.enum(['web', 'desktop']), deviceName: text(120).optional() })
interface UserRow { id: string; username: string; display_name: string; password_hash: string; disabled: boolean; avatar_version?: number }
interface Session { id: string; client: 'web' | 'desktop'; user: AccountUser }
interface SessionRow extends UserRow { session_id: string; client: Session['client']; ttl: number }
export const accountUser = (row: Pick<UserRow, 'id' | 'username' | 'display_name' | 'avatar_version'>): AccountUser =>
  ({ id: row.id, username: row.username, displayName: row.display_name, avatarVersion: row.avatar_version ?? 0 })

export async function userSession({ db, config }: Deps, request: FastifyRequest, reply: FastifyReply): Promise<Session> {
  const authorization = request.headers.authorization
  const client = authorization === undefined ? 'web' : 'desktop'
  const token = tokenSchema.safeParse(client === 'web' ? request.cookies[WEB_COOKIE] : authorization?.match(/^Bearer (\S+)$/i)?.[1])
  if (!token.success) throw new HttpError(401)
  const idleAge = client === 'web' ? WEB_AGE : DESKTOP_AGE
  const maxAge = client === 'web' ? WEB_MAX_AGE : DESKTOP_MAX_AGE
  const { rows: [row] } = await db.query<SessionRow>(`UPDATE sessions s SET last_seen_at=now(),
    expires_at=least(now()+make_interval(secs => $3), s.created_at+make_interval(secs => $4))
    FROM users u WHERE s.user_id=u.id AND s.token_hash=$1 AND s.client=$2 AND s.expires_at>now() AND s.created_at+make_interval(secs => $4)>now() AND NOT u.disabled
    RETURNING s.id AS session_id, s.client, u.id, u.username, u.display_name, u.avatar_version, ceil(extract(epoch FROM s.expires_at-now()))::int AS ttl`,
  [tokenHash(token.data, config.sessionPepper), client, idleAge, maxAge])
  if (!row) throw new HttpError(401)
  if (client === 'web') reply.setCookie(WEB_COOKIE, token.data, { ...cookieFlags, maxAge: row.ttl })
  return { id: row.session_id, client: row.client, user: accountUser(row) }
}

export function registerAuth(app: FastifyInstance, deps: Deps, dummyHash: Promise<string>) {
  const { db, config } = deps
  const limits = loginLimits(10, 15)
  const passwordLimits = loginLimits(10, 15)
  app.post('/api/auth/login', async (request, reply) => {
    const parsed = loginBody.safeParse(request.body)
    const input = parsed.data
    const name = input?.username ?? ''
    const key = name.toLowerCase()
    const ip = clientIp(request, config.trustedProxyCidrs)
    const deny = async (status: number) => {
      await access(db, request, 'user', name, 'login', false, config.trustedProxyCidrs)
      throw new HttpError(status)
    }
    if (limits.rateLimited(ip)) throw new HttpError(429)
    if (!input || limits.locked(key)) return deny(401)
    const { rows: [candidate] } = await db.query<UserRow>('SELECT * FROM users WHERE username=$1', [name])
    const valid = await verifyPassword(candidate?.password_hash ?? await dummyHash, input.password)
    if (!candidate || !valid || candidate.disabled || limits.locked(key)) {
      limits.fail(key)
      return deny(401)
    }
    const token = randomToken()
    const web = input.client === 'web'
    const account = await transaction(db, async tx => {
      // Do not issue a session against a credential that was reset or disabled during verification.
      const { rows: [row] } = await tx.query<UserRow>('SELECT * FROM users WHERE id=$1 AND password_hash=$2 AND NOT disabled FOR UPDATE',
        [candidate.id, candidate.password_hash])
      if (!row || limits.locked(key)) return null
      await tx.query(`INSERT INTO sessions (user_id, token_hash, client, device_name, expires_at, ip, user_agent)
        VALUES ($1,$2,$3,$4,now()+make_interval(secs => $5),$6,$7)`,
      [row.id, tokenHash(token, config.sessionPepper), input.client, input.deviceName ?? '', web ? WEB_AGE : DESKTOP_AGE, ip, userAgent(request)])
      await access(tx, request, 'user', name, 'login', true, config.trustedProxyCidrs)
      const { rows: [state] } = await tx.query<{ account_is_empty: boolean }>('SELECT NOT EXISTS (SELECT 1 FROM records WHERE user_id=$1) AS account_is_empty', [row.id])
      return { user: accountUser(row), accountIsEmpty: state.account_is_empty }
    })
    if (!account) return deny(401)
    limits.success(key)
    if (web) reply.setCookie(WEB_COOKIE, token, { ...cookieFlags, maxAge: WEB_AGE })
    return { ...account, ...(!web && { token }) }
  })

  app.get('/api/auth/me', async (request, reply) => {
    const session = await userSession(deps, request, reply)
    return { user: session.user }
  })

  app.post('/api/auth/password', async (request, reply) => {
    const session = await userSession(deps, request, reply)
    const { currentPassword, newPassword } = parse(passwordBody, request.body)
    const ip = clientIp(request, config.trustedProxyCidrs)
    const key = `${session.user.id}|${ip}`
    if (passwordLimits.rateLimited(ip) || passwordLimits.locked(key)) throw new HttpError(429)
    const { rows: [row] } = await db.query<UserRow>('SELECT * FROM users WHERE id=$1 AND NOT disabled', [session.user.id])
    if (!row) throw new HttpError(401)
    if (!await verifyPassword(row.password_hash, currentPassword)) {
      passwordLimits.fail(key)
      await access(db, request, 'user', row.username, 'password-change', false, config.trustedProxyCidrs)
      return reply.code(400).send({ error: 'current-password-wrong' })
    }
    if (newPassword === currentPassword) return reply.code(400).send({ error: 'same-password' })
    const hash = await hashPassword(newPassword)
    const changed = await transaction(db, async tx => {
      const { rowCount } = await tx.query('UPDATE users SET password_hash=$2, updated_at=now() WHERE id=$1 AND password_hash=$3', [row.id, hash, row.password_hash])
      if (!rowCount) return false
      await tx.query('DELETE FROM sessions WHERE user_id=$1 AND id<>$2', [row.id, session.id])
      await access(tx, request, 'user', row.username, 'password-change', true, config.trustedProxyCidrs)
      return true
    })
    if (!changed) throw new HttpError(409)
    passwordLimits.success(key)
    return reply.code(204).send()
  })

  app.post('/api/auth/logout', async (request, reply) => {
    const session = await userSession(deps, request, reply)
    await db.query('DELETE FROM sessions WHERE id=$1 AND user_id=$2', [session.id, session.user.id])
    if (session.client === 'web') reply.clearCookie(WEB_COOKIE, cookieFlags)
    return reply.code(204).send()
  })

  return () => { limits.prune(); passwordLimits.prune() }
}
