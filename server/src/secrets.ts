import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { userSession } from './auth'
import { transaction } from './db'
import { HttpError, parse, type Deps } from './http'
import { decrypt, encrypt, text } from './security'
import type { SecretMasked } from '../../src/shared/sync'

// The contract also allows opaque names for addon manifests and future secret kinds.
const nameParams = z.object({ name: text(300).refine(name => name !== 'plain') })
const secretBody = z.object({ value: text(32 * 1024) })
interface SecretRow extends ReturnType<typeof encrypt> { name: string; last4: string; updated_at: Date }
const aad = (userId: string, name: string) => `${userId}|${name}`

export function registerSecrets(app: FastifyInstance, deps: Deps, onChange?: (userId: string) => void) {
  const { db, config } = deps
  app.get('/api/secrets', async (request, reply): Promise<SecretMasked[]> => {
    const { user } = await userSession(deps, request, reply)
    const { rows } = await db.query<SecretRow>('SELECT name,last4,updated_at FROM secrets WHERE user_id=$1 ORDER BY name', [user.id])
    return rows.map(row => ({ name: row.name, masked: `••••${row.last4}`, updatedAt: row.updated_at.getTime() }))
  })

  app.get('/api/secrets/plain', async (request, reply) => {
    const { user, client } = await userSession(deps, request, reply)
    if (client !== 'desktop') throw new HttpError(403)
    const { rows } = await db.query<SecretRow>('SELECT name,ciphertext,iv,tag FROM secrets WHERE user_id=$1', [user.id])
    return Object.fromEntries(rows.map(row => [row.name, decrypt(config.secretsKey, aad(user.id, row.name), row)]))
  })

  app.put('/api/secrets/:name', async (request, reply) => {
    const { user } = await userSession(deps, request, reply)
    const { name } = parse(nameParams, request.params)
    const { value } = parse(secretBody, request.body)
    const { ciphertext, iv, tag } = encrypt(config.secretsKey, aad(user.id, name), value)
    const chars = Array.from(value)
    const last4 = chars.length > 4 ? chars.slice(-4).join('') : ''
    await transaction(db, async (tx) => {
      const lock = await tx.query('SELECT id FROM users WHERE id=$1 AND NOT disabled FOR UPDATE', [user.id])
      if (!lock.rowCount) throw new HttpError(401)
      await tx.query(`INSERT INTO secrets (user_id,name,ciphertext,iv,tag,last4) VALUES ($1,$2,$3,$4,$5,$6)
        ON CONFLICT (user_id,name) DO UPDATE SET ciphertext=excluded.ciphertext,iv=excluded.iv,tag=excluded.tag,last4=excluded.last4,updated_at=now()`,
      [user.id, name, ciphertext, iv, tag, last4])
    })
    onChange?.(user.id)
    return reply.code(204).send()
  })

  app.delete('/api/secrets/:name', async (request, reply) => {
    const { user } = await userSession(deps, request, reply)
    const { name } = parse(nameParams, request.params)
    await transaction(db, async (tx) => {
      const lock = await tx.query('SELECT id FROM users WHERE id=$1 AND NOT disabled FOR UPDATE', [user.id])
      if (!lock.rowCount) throw new HttpError(401)
      await tx.query('DELETE FROM secrets WHERE user_id=$1 AND name=$2', [user.id, name])
    })
    onChange?.(user.id)
    return reply.code(204).send()
  })
}
