import { readFile, readdir } from 'node:fs/promises'
import type { Pool, PoolClient } from 'pg'

export async function transaction<T>(db: Pool, action: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await db.connect()
  let discard = false
  try {
    await client.query('BEGIN')
    const value = await action(client)
    await client.query('COMMIT')
    return value
  } catch (error) {
    try { await client.query('ROLLBACK') } catch { discard = true }
    throw error
  } finally {
    client.release(discard)
  }
}

export async function migrate(db: Pool, dir = new URL('../migrations/', import.meta.url)) {
  const files = (await readdir(dir)).filter(name => /^\d+_.+\.sql$/.test(name)).sort()
  if (!files.length) throw new Error('No database migrations found')
  await transaction(db, async tx => {
    await tx.query("SELECT pg_advisory_xact_lock(hashtext('lestreaming:schema_migrations'))")
    await tx.query('CREATE TABLE IF NOT EXISTS schema_migrations (filename text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())')
    const { rows } = await tx.query<{ filename: string }>('SELECT filename FROM schema_migrations')
    const applied = new Set(rows.map(row => row.filename))
    for (const file of files) {
      if (applied.has(file)) continue
      await tx.query(await readFile(new URL(file, dir), 'utf8'))
      await tx.query('INSERT INTO schema_migrations (filename) VALUES ($1)', [file])
    }
  })
}

export async function housekeeping(db: Pool) {
  await db.query(`DELETE FROM sessions WHERE expires_at <= now();
    DELETE FROM admin_sessions WHERE expires_at <= now();
    DELETE FROM record_conflicts WHERE created_at < now() - interval '30 days';
    DELETE FROM applied_ops WHERE created_at < now() - interval '30 days';
    DELETE FROM access_log WHERE at < now() - interval '90 days'`)
}
