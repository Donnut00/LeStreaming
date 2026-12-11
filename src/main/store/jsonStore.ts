import { existsSync, mkdirSync, readFileSync, renameSync, statSync } from 'node:fs'
import { rename, unlink, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

interface Envelope<D> {
  schemaVersion: number
  data: D
}

export interface JsonStoreOptions<T> {
  filePath: string
  schemaVersion: number
  defaults: T
  debounceMs?: number
  /** Test seam for the final atomic rename. */
  renameFile?: (from: string, to: string) => Promise<void>
  migrate?: (rawData: unknown, fromVersion: number) => T
  /** Transforms the data just before it is written (e.g. encrypting fields). */
  encode?: (data: T) => unknown
  /** Inverse of encode, applied to data stored with the current schemaVersion. */
  decode?: (raw: unknown) => T
}

export interface JsonStore<T> {
  get(): T
  set(data: T): void
  update(updater: (current: T) => T): T
  flush(): Promise<void>
}

function clone<T>(value: T): T {
  return structuredClone(value)
}

function loadInitial<T>(options: JsonStoreOptions<T>): T {
  if (!existsSync(options.filePath)) {
    return clone(options.defaults)
  }
  const preserveCorrupt = (): void => {
    try {
      if (!statSync(options.filePath).isFile()) return
      renameSync(options.filePath, `${options.filePath}.corrupt-${Date.now()}`)
      console.warn(`jsonStore: preserved corrupt file ${options.filePath}`)
    } catch { /* best-effort */ }
  }
  try {
    const parsed = JSON.parse(readFileSync(options.filePath, 'utf8')) as Partial<Envelope<unknown>>
    if (typeof parsed !== 'object' || parsed === null || !('data' in parsed)) {
      preserveCorrupt()
      return clone(options.defaults)
    }
    const version = typeof parsed.schemaVersion === 'number' ? parsed.schemaVersion : 0
    if (version !== options.schemaVersion && options.migrate) {
      return options.migrate(parsed.data, version)
    }
    return options.decode ? options.decode(parsed.data) : parsed.data as T
  } catch {
    preserveCorrupt()
    return clone(options.defaults)
  }
}

export function createJsonStore<T>(options: JsonStoreOptions<T>): JsonStore<T> {
  const debounceMs = options.debounceMs ?? 150
  let state: T = loadInitial(options)
  let timer: NodeJS.Timeout | null = null
  let writeChain: Promise<void> = Promise.resolve()
  let dirty = false
  let version = 0
  let seq = 0
  const renameFile = options.renameFile ?? rename
  const transient = (error: unknown): boolean => ['EPERM', 'EBUSY', 'EACCES'].includes((error as NodeJS.ErrnoException)?.code ?? '')

  const writeNow = async (): Promise<void> => {
    const snapshot: Envelope<unknown> = {
      schemaVersion: options.schemaVersion,
      data: options.encode ? options.encode(clone(state)) : clone(state)
    }
    const written = version
    mkdirSync(dirname(options.filePath), { recursive: true })
    const tmpPath = `${options.filePath}.${process.pid}.${++seq}.tmp`
    try {
      await writeFile(tmpPath, JSON.stringify(snapshot, null, 2), 'utf8')
      // Windows Defender/indexers can hold the target briefly: retry transient rename errors.
      for (let attempt = 0; ; attempt++) {
        try { await renameFile(tmpPath, options.filePath); break }
        catch (error) {
          if (attempt >= 3 || !transient(error)) throw error
          await new Promise((resolve) => setTimeout(resolve, 25 * (attempt + 1)))
        }
      }
    } catch (error) {
      await unlink(tmpPath).catch(() => undefined)
      throw error // dirty stays true so the next flush retries
    }
    // Only clean if nothing changed while writing.
    if (written === version) dirty = false
  }

  const enqueueWrite = (): Promise<void> => {
    writeChain = writeChain.then(writeNow, writeNow)
    return writeChain
  }

  const scheduleWrite = (): void => {
    dirty = true
    version++
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
      timer = null
      enqueueWrite().catch(() => { /* dirty stays set: the next flush retries */ })
    }, debounceMs)
  }

  return {
    get(): T {
      return clone(state)
    },
    set(data: T): void {
      state = clone(data)
      scheduleWrite()
    },
    update(updater: (current: T) => T): T {
      state = clone(updater(clone(state)))
      scheduleWrite()
      return clone(state)
    },
    async flush(): Promise<void> {
      if (timer) {
        clearTimeout(timer)
        timer = null
      }
      if (dirty) {
        await enqueueWrite()
      } else {
        await writeChain
      }
    }
  }
}
