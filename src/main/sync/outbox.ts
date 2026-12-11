import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import type { PushOp } from '@shared/sync'
import { createJsonStore } from '@core/store/jsonStore'
import type { SecretCrypto } from '@core/store/secrets'

export type OutboxItem =
  | { kind: 'record'; op: PushOp }
  | { kind: 'secret'; id: string; name: string; action: 'put' | 'delete'; encryptedValue?: string }

export const outboxItemId = (item: OutboxItem): string => (item.kind === 'record' ? item.op.opId : item.id)

export interface OutboxStore {
  list(): OutboxItem[]
  count(): number
  enqueueRecord(op: PushOp, opts?: { coalesce?: boolean }): void
  enqueueSecret(name: string, action: 'put' | 'delete', plainValue?: string): void
  decryptSecret(item: Extract<OutboxItem, { kind: 'secret' }>): string | null
  markInFlight(ids: Iterable<string>): void
  clearInFlight(): void
  removeByIds(ids: ReadonlySet<string>): Promise<void>
  clear(): Promise<void>
  flush(): Promise<void>
}

export function createOutboxStore(userDataDir: string, crypto: SecretCrypto): OutboxStore {
  const store = createJsonStore<OutboxItem[]>({
    filePath: join(userDataDir, 'outbox.json'),
    schemaVersion: 1,
    defaults: [],
    debounceMs: 0
  })
  const inFlight = new Set<string>()

  return {
    list: () => store.get(),
    count: () => store.get().length,

    enqueueRecord(op, opts) {
      store.update((items) => {
        if (opts?.coalesce) {
          for (let i = items.length - 1; i >= 0; i--) {
            const cur = items[i]
            if (
              cur.kind === 'record' &&
              cur.op.collection === op.collection &&
              cur.op.key === op.key &&
              !inFlight.has(cur.op.opId)
            ) {
              const next = [...items]
              next[i] = { kind: 'record', op: { ...op, baseVersion: cur.op.baseVersion } }
              return next
            }
          }
        }
        return [...items, { kind: 'record', op }]
      })
    },

    enqueueSecret(name, action, plainValue) {
      let encryptedValue: string | undefined
      if (action === 'put') {
        if (!crypto.isAvailable()) throw new Error('Archivio sicuro del sistema operativo non disponibile')
        encryptedValue = crypto.encrypt(plainValue ?? '')
      }
      const entry: OutboxItem = {
        kind: 'secret',
        id: randomUUID(),
        name,
        action,
        ...(encryptedValue !== undefined ? { encryptedValue } : {})
      }
      store.update((items) => {
        for (let i = items.length - 1; i >= 0; i--) {
          const cur = items[i]
          if (cur.kind === 'secret' && cur.name === name && !inFlight.has(cur.id)) {
            const next = [...items]
            next[i] = entry
            return next
          }
        }
        return [...items, entry]
      })
    },

    decryptSecret(item) {
      if (item.action !== 'put' || !item.encryptedValue || !crypto.isAvailable()) return null
      try {
        return crypto.decrypt(item.encryptedValue)
      } catch {
        return null
      }
    },

    markInFlight(ids) {
      for (const id of ids) inFlight.add(id)
    },

    clearInFlight() {
      inFlight.clear()
    },

    async removeByIds(ids) {
      if (ids.size === 0) return
      store.update((items) => items.filter((item) => !ids.has(outboxItemId(item))))
      for (const id of ids) inFlight.delete(id)
      await store.flush()
    },

    async clear() {
      inFlight.clear()
      store.set([])
      await store.flush()
    },

    flush: () => store.flush()
  }
}
