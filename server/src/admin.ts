import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { verifySync } from 'otplib'
import { z } from 'zod'
import { accountUser } from './auth'
import { transaction } from './db'
import { access, csrf, HttpError, parse, type Deps, userAgent } from './http'
import { ADMIN_COOKIE, ADMIN_IDLE, clientIp, cookieFlags, decrypt, hashPassword, loginLimits, passwordSchema, randomToken, temporaryPassword, text, tokenHash, tokenSchema, usernameSchema, verifyPassword } from './security'

const adminCredentials = z.object({ username: usernameSchema, password: passwordSchema, totp: z.string().regex(/^\d{6}$/).optional() })
const userFields = z.object({ username: usernameSchema, displayName: text(120) })
const userPatch = userFields.partial().refine(fields => fields.username !== undefined || fields.displayName !== undefined)
const userParams = z.object({ id: z.uuid() })
const sessionParams = userParams.extend({ sessionId: z.uuid() })
const listQuery = z.object({ limit: z.string().regex(/^\d{1,3}$/).transform(Number).pipe(z.number().min(1).max(500)).optional() })
interface Admin { id: string; username: string; password_hash: string; totp_secret_encrypted: Buffer; last_totp_step: string | null }
interface AdminSession { id: string; username: string; ttl: number }
const userColumns = 'id, username, display_name, disabled, created_at, updated_at'
interface ManagedUser { id: string; username: string; display_name: string; disabled: boolean; created_at: Date; updated_at: Date }
const managed = (row: ManagedUser) => ({ ...accountUser(row), disabled: row.disabled, createdAt: row.created_at, updatedAt: row.updated_at })

export function registerAdmin(app: FastifyInstance, { db, config }: Deps, dummyHash: Promise<string>) {
  const limits = loginLimits(5, 30)
  async function session(request: FastifyRequest, reply: FastifyReply): Promise<AdminSession> {
    const token = tokenSchema.safeParse(request.cookies[ADMIN_COOKIE])
    if (!token.success) throw new HttpError(401)
    const { rows: [row] } = await db.query<AdminSession>(`UPDATE admin_sessions s SET last_seen_at=now(),
      expires_at=least(now()+interval '30 minutes', s.created_at+interval '8 hours') FROM admins a
      WHERE s.admin_id=a.id AND s.token_hash=$1 AND s.expires_at>now() AND s.created_at+interval '8 hours'>now()
      RETURNING s.id,a.username,ceil(extract(epoch FROM s.expires_at-now()))::int AS ttl`, [tokenHash(token.data, config.sessionPepper)])
    if (!row) throw new HttpError(401)
    reply.setCookie(ADMIN_COOKIE, token.data, { ...cookieFlags, maxAge: row.ttl })
    return row
  }

  app.post('/admin-api/login', async (request, reply) => {
    const input = adminCredentials.safeParse(request.body).data
    const name = input?.username ?? ''
    const key = name.toLowerCase()
    const ip = clientIp(request, config.trustedProxyCidrs)
    const deny = async (status: number) => {
      await access(db, request, 'admin', name, 'login', false, config.trustedProxyCidrs)
      throw new HttpError(status)
    }
    if (limits.rateLimited(ip)) throw new HttpError(429)
    try { csrf(request, config.adminOrigin) } catch { return deny(403) }
    if (!input || limits.locked(key)) return deny(401)
    const { rows: [admin] } = await db.query<Admin>('SELECT * FROM admins WHERE username=$1', [name])
    const passwordOk = await verifyPassword(admin?.password_hash ?? await dummyHash, input.password)
    const encrypted = admin?.totp_secret_encrypted
    const secret = admin && encrypted ? decrypt(config.secretsKey, `${admin.id}|totp`, {
      iv: encrypted.subarray(0, 12), tag: encrypted.subarray(12, 28), ciphertext: encrypted.subarray(28)
    }) : undefined
    const totpResult = input.totp && secret ? verifySync({ token: input.totp, secret, epochTolerance: [5, 0] }) : undefined
    const totpStep = totpResult?.valid && 'timeStep' in totpResult && typeof totpResult.timeStep === 'number' ? totpResult.timeStep : undefined
    const totpOk = Boolean(admin && totpStep !== undefined && (admin.last_totp_step === null || totpStep > Number(admin.last_totp_step)))
    if (!admin || !passwordOk || !totpOk || limits.locked(key)) {
      limits.fail(key)
      return deny(401)
    }
    const token = randomToken()
    const created = await transaction(db, async tx => {
      const current = await tx.query<{ id: string; last_totp_step: string | null }>('SELECT id, last_totp_step FROM admins WHERE id=$1 AND password_hash=$2 FOR UPDATE', [admin.id, admin.password_hash])
      const lockedRow = current.rows[0]
      if (!lockedRow || limits.locked(key) || (lockedRow.last_totp_step !== null && totpStep! <= Number(lockedRow.last_totp_step))) return false
      await tx.query('UPDATE admins SET last_totp_step=$2 WHERE id=$1', [admin.id, totpStep])
      await tx.query(`INSERT INTO admin_sessions (admin_id,token_hash,expires_at,ip,user_agent)
        VALUES ($1,$2,now()+interval '30 minutes',$3,$4)`, [admin.id, tokenHash(token, config.sessionPepper), ip, userAgent(request)])
      await access(tx, request, 'admin', name, 'login', true, config.trustedProxyCidrs)
      return true
    })
    if (!created) return deny(401)
    limits.success(key)
    return reply.setCookie(ADMIN_COOKIE, token, { ...cookieFlags, maxAge: ADMIN_IDLE }).code(204).send()
  })

  app.get('/admin-api/me', async (request, reply) => {
    const { username } = await session(request, reply)
    return { username }
  })
  app.post('/admin-api/logout', async (request, reply) => {
    const current = await session(request, reply)
    await db.query('DELETE FROM admin_sessions WHERE id=$1', [current.id])
    return reply.clearCookie(ADMIN_COOKIE, cookieFlags).code(204).send()
  })
  app.get('/admin-api/users', async (request, reply) => {
    await session(request, reply)
    const { rows } = await db.query<ManagedUser>(`SELECT ${userColumns} FROM users ORDER BY username`)
    return rows.map(managed)
  })
  app.get('/admin-api/users/:id', async (request, reply) => {
    await session(request, reply)
    const { id } = parse(userParams, request.params)
    const { rows: [row] } = await db.query<ManagedUser>(`SELECT ${userColumns} FROM users WHERE id=$1`, [id])
    if (!row) throw new HttpError(404)
    return { user: managed(row) }
  })
  app.post('/admin-api/users', async (request, reply) => {
    const current = await session(request, reply)
    const { username, displayName, password } = parse(z.object({ username: usernameSchema, password: z.string().min(6).max(256), displayName: z.union([z.literal(''), text(120)]).optional() }), request.body)
    const hash = await hashPassword(password)
    const { rows: [row] } = await db.query<ManagedUser>(`INSERT INTO users (username,display_name,password_hash)
      VALUES ($1,$2,$3) ON CONFLICT (username) DO NOTHING RETURNING ${userColumns}`, [username, displayName?.trim() || username, hash])
    if (!row) throw new HttpError(409)
    await access(db, request, 'admin', current.username, 'user:create', true, config.trustedProxyCidrs)
    return reply.code(201).send({ user: managed(row) })
  })
  app.patch('/admin-api/users/:id', async (request, reply) => {
    const current = await session(request, reply)
    const { id } = parse(userParams, request.params)
    const { username, displayName } = parse(userPatch, request.body)
    const { rows: [row] } = await db.query<ManagedUser>(`UPDATE users SET username=coalesce($2,username),
      display_name=coalesce($3,display_name),updated_at=now() WHERE id=$1 RETURNING ${userColumns}`, [id, username, displayName])
    if (!row) throw new HttpError(404)
    await access(db, request, 'admin', current.username, 'user:update', true, config.trustedProxyCidrs)
    return { user: managed(row) }
  })
  app.post('/admin-api/users/:id/reset-password', async (request, reply) => {
    const current = await session(request, reply)
    const { id } = parse(userParams, request.params)
    const password = temporaryPassword()
    const hash = await hashPassword(password)
    await transaction(db, async tx => {
      if (!(await tx.query('UPDATE users SET password_hash=$2,updated_at=now() WHERE id=$1', [id, hash])).rowCount) throw new HttpError(404)
      await tx.query('DELETE FROM sessions WHERE user_id=$1', [id])
      await access(tx, request, 'admin', current.username, 'user:reset-password', true, config.trustedProxyCidrs)
    })
    return { temporaryPassword: password }
  })
  for (const action of ['disable', 'enable'] as const) {
    app.post(`/admin-api/users/:id/${action}`, async (request, reply) => {
      const current = await session(request, reply)
      const { id } = parse(userParams, request.params)
      await transaction(db, async tx => {
        if (!(await tx.query('UPDATE users SET disabled=$2,updated_at=now() WHERE id=$1', [id, action === 'disable'])).rowCount) throw new HttpError(404)
        if (action === 'disable') await tx.query('DELETE FROM sessions WHERE user_id=$1', [id])
        await access(tx, request, 'admin', current.username, `user:${action}`, true, config.trustedProxyCidrs)
      })
      return reply.code(204).send()
    })
  }
  app.delete('/admin-api/users/:id', async (request, reply) => {
    const current = await session(request, reply)
    const { id } = parse(userParams, request.params)
    const { confirm } = parse(z.object({ confirm: usernameSchema }), request.body)
    if (!(await db.query('DELETE FROM users WHERE id=$1 AND username::text=$2', [id, confirm])).rowCount) throw new HttpError(404)
    await access(db, request, 'admin', current.username, 'user:delete', true, config.trustedProxyCidrs)
    return reply.code(204).send()
  })
  app.get('/admin-api/users/:id/sessions', async (request, reply) => {
    await session(request, reply)
    const { id } = parse(userParams, request.params)
    const { rows } = await db.query(`SELECT id,client,device_name AS "deviceName",created_at AS "createdAt",
      last_seen_at AS "lastSeenAt",expires_at AS "expiresAt",host(ip) AS ip,user_agent AS "userAgent"
      FROM sessions WHERE user_id=$1 AND expires_at>now() ORDER BY last_seen_at DESC`, [id])
    return rows
  })
  app.delete('/admin-api/users/:id/sessions/:sessionId', async (request, reply) => {
    const current = await session(request, reply)
    const { id, sessionId } = parse(sessionParams, request.params)
    if (!(await db.query('DELETE FROM sessions WHERE user_id=$1 AND id=$2', [id, sessionId])).rowCount) throw new HttpError(404)
    await access(db, request, 'admin', current.username, 'session:revoke', true, config.trustedProxyCidrs)
    return reply.code(204).send()
  })
  app.get('/admin-api/access-log', async (request, reply) => {
    await session(request, reply)
    const { limit = 100 } = parse(listQuery, request.query)
    const { rows } = await db.query(`SELECT id,at,actor_kind AS "actorKind",username_attempted AS "usernameAttempted",host(ip) AS ip,action,success
      FROM access_log ORDER BY at DESC,id DESC LIMIT $1`, [limit])
    return rows
  })
  return limits.prune
}
