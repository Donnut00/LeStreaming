import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { SYNC_COLLECTIONS, type PullResponse, type PushResponse, type SyncCollection, type SyncRecord } from '@shared/sync'
import { isValidSettingsRecord } from '@core/sync/recordMapping'
import { userSession } from './auth'
import { transaction } from './db'
import { HttpError, parse, type Deps } from './http'
import { text } from './security'

const MAX_CLIENT_FUTURE_MS = 5 * 60_000
const counter = z.int().nonnegative()
const opSchema = z.object({
  opId: text(300),
  collection: z.enum(SYNC_COLLECTIONS),
  key: text(300),
  value: z.unknown(),
  baseVersion: counter,
  clientUpdatedAt: counter
}).superRefine((op, ctx) => {
  if (op.collection === 'settings' && !isValidSettingsRecord(op.key, op.value)) {
    ctx.addIssue({ code: 'custom', path: ['key'], message: 'Invalid settings record' })
  }
}).transform((op, ctx) => {
  try {
    const json = JSON.stringify(op.value, (_key, item: unknown) => {
      if (typeof item === 'number' && !Number.isFinite(item)) throw new Error('Non-finite JSON number')
      return item
    })
    if (json !== undefined && Buffer.byteLength(json) <= 256 * 1024) return { ...op, value: json }
  } catch { /* Treat unrepresentable values as invalid input. */ }
  ctx.addIssue({ code: 'custom', path: ['value'], message: 'Invalid record value' })
  return z.NEVER
})
const pushBody = z.object({ ops: z.array(opSchema).max(500) })
const decimal = z.string().regex(/^\d+$/).transform(Number).pipe(counter)
const pullQuery = z.object({ since: decimal.optional(), limit: decimal.pipe(z.number().min(1).max(500)).optional() })
interface Row {
  collection: SyncCollection; key: string; value: unknown; deleted: boolean
  version: string; client_updated_at: string; updated_at: Date
}
function record(row: Row): SyncRecord {
  return { collection: row.collection, key: row.key, value: row.value, deleted: row.deleted,
    version: Number(row.version), clientUpdatedAt: Number(row.client_updated_at), updatedAt: row.updated_at.getTime() }
}

export function registerSync(app: FastifyInstance, deps: Deps, publish?: (userId: string, sessionId: string, cursor: number) => void) {
  const { db } = deps
  app.post('/api/sync/push', { bodyLimit: 4 * 1024 * 1024 }, async (request, reply): Promise<PushResponse> => {
    const { user, id } = await userSession(deps, request, reply)
    const { ops } = parse(pushBody, request.body)
    const maxClientUpdatedAt = Date.now() + MAX_CLIENT_FUTURE_MS
    const { results, cursor, changed } = await transaction(db, async tx => {
      // Serialize all writers per account, including first writes to absent keys, so pull cursors never skip a late commit.
      const lock = await tx.query('SELECT id FROM users WHERE id=$1 AND NOT disabled FOR UPDATE', [user.id])
      if (!lock.rowCount) throw new HttpError(401)
      const results: PushResponse['results'] = []
      let changed = false
      for (const op of ops) {
        const key = [user.id, op.collection, op.key]
        const { rows: [existing] } = await tx.query<Row>('SELECT * FROM records WHERE user_id=$1 AND collection=$2 AND key=$3', key)
        const applied = await tx.query('INSERT INTO applied_ops (user_id,op_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [user.id, op.opId])
        if (!applied.rowCount) {
          if (!existing) throw new HttpError(409)
          results.push({ opId: op.opId, status: 'duplicate', record: record(existing) })
          continue
        }
        let clientUpdatedAt = op.clientUpdatedAt
        if (clientUpdatedAt > maxClientUpdatedAt) {
          console.warn(`Clamped future clientUpdatedAt for ${op.collection}/${op.key}`)
          clientUpdatedAt = maxClientUpdatedAt
        }
        // shortcut: client clocks decide LWW; upgrade to hybrid logical clocks if devices with wrong clocks appear.
        const wins = !existing || clientUpdatedAt > Number(existing.client_updated_at)
        if (existing) {
          await tx.query(`INSERT INTO record_conflicts (user_id,collection,key,losing_value,losing_client_updated_at) VALUES ($1,$2,$3,$4,$5)`,
            [...key, wins ? JSON.stringify(existing.value) : op.value, wins ? existing.client_updated_at : clientUpdatedAt])
        }
        if (!wins) {
          results.push({ opId: op.opId, status: 'superseded', record: record(existing) })
          continue
        }
        const { rows: [updated] } = await tx.query<Row>(`INSERT INTO records (user_id,collection,key,value,deleted,client_updated_at)
          VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (user_id,collection,key) DO UPDATE SET
          value=excluded.value,deleted=excluded.deleted,version=excluded.version,client_updated_at=excluded.client_updated_at,updated_at=statement_timestamp()
          RETURNING *`, [...key, op.value, op.value === 'null', clientUpdatedAt])
        results.push({ opId: op.opId, status: 'applied', record: record(updated) })
        changed = true
      }
      const { rows: [latest] } = await tx.query<{ version: string }>('SELECT version FROM records WHERE user_id=$1 ORDER BY version DESC LIMIT 1', [user.id])
      return { results, cursor: Number(latest?.version ?? 0), changed }
    })
    if (changed) publish?.(user.id, id, cursor)
    return { results, cursor }
  })

  app.get('/api/sync/pull', async (request, reply): Promise<PullResponse> => {
    const { user } = await userSession(deps, request, reply)
    const { since = 0, limit = 500 } = parse(pullQuery, request.query)
    const { rows } = await db.query<Row>('SELECT * FROM records WHERE user_id=$1 AND version>$2 ORDER BY version LIMIT $3', [user.id, since, limit + 1])
    const records = rows.slice(0, limit).map(record)
    return { records, cursor: records.at(-1)?.version ?? since, more: rows.length > limit }
  })
}
