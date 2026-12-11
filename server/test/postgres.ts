import { execFileSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
import { Pool } from 'pg'
import type { TestProject } from 'vitest/node'

declare module 'vitest' {
  interface ProvidedContext { databaseUrl: string | null }
}

const docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120_000 }).trim()

export default async function setup(project: TestProject) {
  try { docker('info') } catch {
    console.warn('Skipping Postgres integration tests: docker info failed (Docker daemon unavailable).')
    project.provide('databaseUrl', null)
    return
  }
  const id = docker('run', '-d', '--rm', '-e', 'POSTGRES_PASSWORD=fake-test-password', '-p', '127.0.0.1::5432', 'postgres:16-alpine')
  const stop = () => { docker('rm', '-f', id) }
  try {
    const port = docker('port', id, '5432/tcp').split(':').at(-1)
    const url = `postgres://postgres:fake-test-password@127.0.0.1:${port}/postgres`
    const db = new Pool({ connectionString: url, connectionTimeoutMillis: 1000 })
    try {
      for (let i = 0; ; i++) {
        try { await db.query('SELECT 1'); break } catch (error) {
          if (i === 59) throw error
          await sleep(500)
        }
      }
    } finally { await db.end() }
    project.provide('databaseUrl', url)
    return stop
  } catch (error) { stop(); throw error }
}
