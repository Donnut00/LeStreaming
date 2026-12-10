import { EventEmitter } from 'node:events'
import net, { type Socket } from 'node:net'

export interface MpvResponseMessage {
  request_id?: number
  error: string
  data?: unknown
}

export interface MpvEventMessage {
  event: string
  id?: number
  name?: string
  data?: unknown
  reason?: string
  file_error?: string
}

export type MpvIncomingMessage = MpvResponseMessage | MpvEventMessage

export interface ParsedChunkResult {
  messages: MpvIncomingMessage[]
  remainder: string
  malformedLines: string[]
}

/**
 * Pure newline-delimited JSON chunk parser for mpv IPC.
 * Handles partial UTF-8 chunks, CRLF/LF line endings, multiple messages per chunk,
 * and isolates malformed JSON lines without dropping valid siblings.
 */
export function parseMpvChunk(carryBuffer: string, chunk: string): ParsedChunkResult {
  const combined = carryBuffer + chunk
  const lines = combined.split(/\r?\n/)
  const remainder = lines.pop() ?? ''
  const messages: MpvIncomingMessage[] = []
  const malformedLines: string[] = []

  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line) continue
    try {
      const parsed = JSON.parse(line) as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        messages.push(parsed as MpvIncomingMessage)
      } else {
        malformedLines.push(line)
      }
    } catch {
      malformedLines.push(line)
    }
  }

  return { messages, remainder, malformedLines }
}

export function isMpvEvent(msg: MpvIncomingMessage): msg is MpvEventMessage {
  return 'event' in msg && typeof msg.event === 'string'
}

export interface MpvPropertyChangeEvent {
  id: number
  name: string
  data: unknown
}

export interface MpvEndFileEvent {
  reason: string
  fileError?: string
}

export interface MpvIpcConnectOptions {
  timeoutMs?: number
  retryDelayMs?: number
}

interface PendingRequest {
  resolve: (value: unknown) => void
  reject: (err: Error) => void
  timer: ReturnType<typeof setTimeout>
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export class MpvIpcClient extends EventEmitter {
  private socket: Socket | null = null
  private buffer = ''
  private nextRequestId = 1
  private pending = new Map<number, PendingRequest>()
  private closed = false

  async connect(pipePath: string, options: MpvIpcConnectOptions = {}): Promise<void> {
    const timeoutMs = options.timeoutMs ?? 5000
    const retryDelayMs = options.retryDelayMs ?? 100
    const deadline = Date.now() + timeoutMs
    let lastError: Error | null = null

    while (!this.closed) {
      try {
        const sock = await this.tryConnectOnce(pipePath)
        if (this.closed) {
          sock.destroy()
          throw new Error('Client IPC mpv chiuso durante la connessione')
        }
        this.attachSocket(sock)
        return
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err))
        if (Date.now() >= deadline) {
          throw new Error(
            `Connessione al pipe mpv non riuscita entro ${timeoutMs} ms: ${lastError.message}`
          )
        }
        await sleep(Math.min(retryDelayMs, Math.max(10, deadline - Date.now())))
      }
    }

    throw new Error('Client IPC mpv chiuso prima della connessione')
  }

  private tryConnectOnce(pipePath: string): Promise<Socket> {
    return new Promise((resolve, reject) => {
      const sock = net.connect(pipePath)
      const onConnect = (): void => {
        sock.removeListener('error', onError)
        resolve(sock)
      }
      const onError = (err: Error): void => {
        sock.removeListener('connect', onConnect)
        sock.destroy()
        reject(err)
      }
      sock.once('connect', onConnect)
      sock.once('error', onError)
    })
  }

  private attachSocket(sock: Socket): void {
    this.socket = sock
    sock.setEncoding('utf8')

    sock.on('data', (chunk: string) => {
      const parsed = parseMpvChunk(this.buffer, chunk)
      this.buffer = parsed.remainder
      for (const msg of parsed.messages) {
        this.handleMessage(msg)
      }
    })

    sock.on('error', (err: Error) => {
      // An 'error' event without listeners would throw in the main process.
      if (!this.closed && this.listenerCount('error') > 0) {
        this.emit('error', err)
      }
    })

    sock.on('close', () => {
      this.socket = null
      this.rejectAllPending(new Error('Connessione IPC con mpv chiusa'))
      this.emit('close')
    })
  }

  private handleMessage(msg: MpvIncomingMessage): void {
    if (isMpvEvent(msg)) {
      if (msg.event === 'property-change' && typeof msg.name === 'string') {
        const payload: MpvPropertyChangeEvent = {
          id: typeof msg.id === 'number' ? msg.id : 0,
          name: msg.name,
          data: msg.data
        }
        this.emit('property-change', payload)
      } else if (msg.event === 'end-file') {
        const payload: MpvEndFileEvent = {
          reason: typeof msg.reason === 'string' ? msg.reason : 'unknown',
          fileError: typeof msg.file_error === 'string' ? msg.file_error : undefined
        }
        this.emit('end-file', payload)
      } else if (msg.event === 'file-loaded') {
        this.emit('file-loaded')
      } else if (msg.event === 'playback-restart') {
        this.emit('playback-restart')
      }
      this.emit('event', msg)
      return
    }

    if (typeof msg.request_id === 'number') {
      const entry = this.pending.get(msg.request_id)
      if (!entry) return
      this.pending.delete(msg.request_id)
      clearTimeout(entry.timer)
      if (msg.error === 'success') {
        entry.resolve(msg.data)
      } else {
        entry.reject(new Error(`mpv IPC error: ${msg.error}`))
      }
    }
  }

  isConnected(): boolean {
    return this.socket !== null && !this.socket.destroyed && !this.closed
  }

  command<T = unknown>(args: unknown[], timeoutMs = 10_000): Promise<T> {
    if (!this.socket || this.socket.destroyed || this.closed) {
      return Promise.reject(new Error('mpv IPC non connesso'))
    }

    const requestId = this.nextRequestId++
    const payload = JSON.stringify({ command: args, request_id: requestId }) + '\n'

    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId)
        reject(new Error(`Timeout comando mpv (${String(args[0])})`))
      }, timeoutMs)

      this.pending.set(requestId, {
        resolve: resolve as (value: unknown) => void,
        reject,
        timer
      })

      try {
        this.socket!.write(payload, 'utf8', (err) => {
          if (err) {
            const pending = this.pending.get(requestId)
            if (pending) {
              this.pending.delete(requestId)
              clearTimeout(pending.timer)
              pending.reject(err)
            }
          }
        })
      } catch (err) {
        this.pending.delete(requestId)
        clearTimeout(timer)
        reject(err instanceof Error ? err : new Error(String(err)))
      }
    })
  }

  async observeProperty(id: number, name: string): Promise<void> {
    await this.command(['observe_property', id, name])
  }

  async setProperty(name: string, value: unknown): Promise<void> {
    await this.command(['set_property', name, value])
  }

  async getProperty<T = unknown>(name: string): Promise<T> {
    return this.command<T>(['get_property', name])
  }

  private rejectAllPending(error: Error): void {
    for (const [id, entry] of this.pending.entries()) {
      clearTimeout(entry.timer)
      entry.reject(error)
      this.pending.delete(id)
    }
  }

  close(): void {
    this.closed = true
    this.rejectAllPending(new Error('Client IPC mpv chiuso'))
    if (this.socket) {
      this.socket.removeAllListeners()
      this.socket.destroy()
      this.socket = null
    }
    this.buffer = ''
  }
}
