import { randomUUID } from 'node:crypto'
import { mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { PushOp } from '@shared/sync'
import { createJsonStore } from '@core/store/jsonStore'
import type { SecretCrypto } from '@core/store/secrets'

export interface SecretChange {
  name: string
  value: string | null
}

export type OutboxItem =
  | { kind: 'record'; op: PushOp }
  | { kind: 'secret'; id: string; name: string; action: 'put' | 'delete'; encryptedValue?: string }

export const outboxItemId = (item: OutboxItem): string => (item.kind === 'record' ? item.op.opId : item.id)

export function createOutboxStore(userDataDir: string, crypto: SecretCrypto) {
  const filePath = join(userDataDir, 'outbox.json')
  let items = createJsonStore<OutboxItem[]>({ filePath, schemaVersion: 1, defaults: [] }).get()
  const inFlight = new Set<string>()

  // Write ahead of the synchronous store setters; pending ops are replayed after a crash.
  const commit = (next: OutboxItem[]): void => {
    mkdirSync(userDataDir, { recursive: true })
    const tmp = `${filePath}.${process.pid}.tmp`
    writeFileSync(tmp, JSON.stringify({ schemaVersion: 1, data: next }), { mode: 0o600, flush: true })
    renameSync(tmp, filePath)
    items = next
  }

  return {
    list: () => items as readonly OutboxItem[],
    count: () => items.length,
    enqueue(ops: readonly PushOp[], secrets: readonly SecretChange[]) {
      const next = [...items]
      for (const op of ops) {
        const last = next.at(-1)
        if (op.collection === 'progress' && last?.kind === 'record' && last.op.collection === op.collection &&
            last.op.key === op.key && !inFlight.has(last.op.opId)) {
          next[next.length - 1] = { kind: 'record', op: { ...op, baseVersion: last.op.baseVersion } }
        } else {
          next.push({ kind: 'record', op })
        }
      }
      for (const { name, value } of secrets) {
        if (value !== null && !crypto.isAvailable()) throw new Error('Archivio sicuro del sistema operativo non disponibile')
        next.push(value === null
          ? { kind: 'secret', id: randomUUID(), name, action: 'delete' }
          : { kind: 'secret', id: randomUUID(), name, action: 'put', encryptedValue: crypto.encrypt(value) })
      }
      if (ops.length || secrets.length) commit(next)
    },
    readSecret(item: Extract<OutboxItem, { kind: 'secret' }>): SecretChange {
      if (item.action === 'delete') return { name: item.name, value: null }
      try {
        if (!item.encryptedValue || !crypto.isAvailable()) throw new Error()
        return { name: item.name, value: crypto.decrypt(item.encryptedValue) }
      } catch {
        throw new Error('Archivio sicuro del sistema operativo non disponibile')
      }
    },
    markInFlight(ids: ReadonlySet<string>) {
      for (const id of ids) inFlight.add(id)
    },
    release(ids: ReadonlySet<string>) {
      for (const id of ids) inFlight.delete(id)
    },
    removeByIds(ids: ReadonlySet<string>) {
      commit(items.filter((item) => !ids.has(outboxItemId(item))))
    },
    clear() {
      if (items.length) commit([])
    }
  }
}
