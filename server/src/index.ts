import { Pool } from 'pg'
import { createApp } from './app'
import { configFromEnv, env } from './config'
import { migrate } from './db'

async function main() {
  const config = configFromEnv()
  const db = new Pool({ connectionString: env('DATABASE_URL'), connectionTimeoutMillis: 10_000 })
  db.on('error', () => console.error('Idle database connection failed'))
  try {
    await migrate(db)
    const app = createApp(db, config)
    try {
      await app.listen({ host: '0.0.0.0', port: 4100 })
    } catch (error) {
      await app.close()
      throw error
    }
    console.info('LeStreaming API listening on port 4100')
    let stopping = false
    const shutdown = async () => {
      if (stopping) return
      stopping = true
      try { await app.close() } finally { await db.end() }
    }
    const signal = () => { void shutdown().catch(() => { console.error('API shutdown failed'); process.exitCode = 1 }) }
    process.on('SIGINT', signal)
    process.on('SIGTERM', signal)
  } catch (error) {
    await db.end()
    throw error
  }
}

void main().catch(() => { console.error('API startup failed; check configuration and database availability'); process.exitCode = 1 })
