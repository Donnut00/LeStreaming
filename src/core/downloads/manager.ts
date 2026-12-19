import { createWriteStream, existsSync, type WriteStream } from 'node:fs'
import { link, mkdir, rename, rm, unlink } from 'node:fs/promises'
import { resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { streamSourceKey, type DownloadBulkRequest, DownloadEnqueueRequest, DownloadItem, DownloadQueueState, MediaType, StreamCandidate } from '@shared/types'
import { buildDownloadFilename, ensureUniquePath } from './filename'
import { pickMostSimilarStream } from './match'

export interface DownloadManagerDeps {
  defaultDir: string
  getDownloadDir: () => string
  findStreams: (type: MediaType, videoId: string) => Promise<StreamCandidate[]>
  onStateChange: (state: DownloadQueueState) => void
  redact: (text: string) => string
  fetcher?: typeof fetch
  idleTimeoutMs?: number
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

// Windows can briefly hold the handle (antivirus/indexer): retry transient rename errors, and re-check the destination.
async function renameWithRetry(partPath: string, destPath: string, dir: string, filename: string): Promise<string> {
  let dest = destPath
  for (let attempt = 0; ; attempt++) {
    if (existsSync(dest)) dest = ensureUniquePath(dir, filename, existsSync)
    try {
      // link fails atomically with EEXIST instead of overwriting; rename is the fallback where hard links are unsupported.
      try { await link(partPath, dest); await unlink(partPath) } catch (error) {
        const code = (error as NodeJS.ErrnoException).code
        if (code === 'EEXIST') { dest = ensureUniquePath(dir, filename, existsSync); continue }
        if (!['EXDEV', 'ENOTSUP', 'EOPNOTSUPP'].includes(code ?? '')) throw error
        await rename(partPath, dest)
      }
      return dest
    } catch (error) {
      if (attempt >= 3 || !['EPERM', 'EBUSY', 'EACCES'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error
      await sleep(100)
    }
  }
}

const fsMessages: Record<string, string> = { ENOSPC: 'Spazio su disco insufficiente', EACCES: 'Permessi insufficienti sulla cartella di download', EPERM: 'Permessi insufficienti sulla cartella di download', ENOENT: 'Cartella di download non disponibile' }

async function fetchWithRedirects(url: string, headers: Record<string, string>, signal: AbortSignal, fetcher: typeof fetch): Promise<Response> {
  let current: URL
  try { current = new URL(url) } catch { throw new Error('URL download non valido') }
  const origin = current.origin
  let crossed = false
  for (let hop = 0; hop <= 10; hop++) {
    if (!['http:', 'https:'].includes(current.protocol)) throw new Error('Protocollo download non consentito')
    const requestHeaders = crossed ? Object.fromEntries(Object.entries(headers).filter(([key]) => key.toLowerCase() === 'user-agent')) : headers
    const response = await fetcher(current.href, { headers: requestHeaders, signal, redirect: 'manual' }).catch(() => { throw new Error('Impossibile scaricare la fonte') })
    if (![301, 302, 303, 307, 308].includes(response.status)) return response
    const location = response.headers.get('location')
    if (!location || hop === 10) throw new Error('Troppi redirect o redirect non valido')
    try { current = new URL(location, current) } catch { throw new Error('Redirect download non valido') }
    if (current.origin !== origin) crossed = true
    await response.body?.cancel()
  }
  throw new Error('Troppi redirect')
}

type Job = { item: DownloadItem; stream?: StreamCandidate; bulkRef?: { videoId: string; referenceStream: StreamCandidate }; controller: AbortController }

export function createDownloadManager(deps: DownloadManagerDeps) {
  const jobs: Job[] = []
  let running = false
  let worker: Promise<void> | undefined
  let disposed = false
  const getState = (): DownloadQueueState => ({ defaultDir: deps.defaultDir, items: jobs.map(({ item }) => ({ ...item })) })
  const emit = (): void => deps.onStateChange(getState())
  const active = (item: DownloadItem): boolean => ['queued', 'resolving', 'downloading'].includes(item.status)
  const pathKey = (p: string): string => process.platform === 'win32' ? resolve(p).toLowerCase() : resolve(p)
  const run = async (job: Job): Promise<void> => {
    const { item, controller } = job
    const signal = controller.signal
    let file: WriteStream | undefined
    let partPath: string | undefined
    let ownsPart = false
    let writeError: Error | undefined
    let response: Response | undefined
    let timedOut = false
    let idle: NodeJS.Timeout | undefined
    const arm = (): void => { clearTimeout(idle); idle = setTimeout(() => { timedOut = true; controller.abort() }, deps.idleTimeoutMs ?? 60_000) }
    try {
      let stream = job.stream
      if (job.bulkRef) {
        item.status = 'resolving'; emit()
        if (signal.aborted) throw new Error('Annullato')
        let onAbort: (() => void) | undefined
        const aborted = new Promise<never>((_, reject) => { onAbort = () => reject(new Error('Annullato')); signal.addEventListener('abort', onAbort, { once: true }) })
        let candidates: StreamCandidate[]
        try { candidates = await Promise.race([deps.findStreams('series', job.bulkRef.videoId), aborted]) } finally { signal.removeEventListener('abort', onAbort!) }
        if (signal.aborted) throw new Error('Annullato')
        stream = pickMostSimilarStream(candidates, job.bulkRef.referenceStream) ?? undefined
        if (!stream) throw new Error('Nessuna fonte disponibile')
        job.stream = stream
        item.sourceKey = streamSourceKey(stream, job.bulkRef.videoId)
      }
      if (!stream) throw new Error('Nessuna fonte disponibile')
      item.addonName = stream.addonName
      item.status = 'downloading'; emit()
      arm()
      response = await fetchWithRedirects(stream.url, stream.proxyHeaders?.request ?? {}, signal, deps.fetcher ?? fetch)
      if (!response.ok) throw new Error(response.status === 401 || response.status === 403 ? 'Accesso AllDebrid rifiutato: verifica la chiave in Impostazioni' : response.status === 404 || response.status === 410 ? 'Fonte non disponibile su AllDebrid' : `Errore HTTP ${response.status}`)
      const contentType = response.headers.get('content-type')?.toLowerCase() ?? ''
      if (contentType.startsWith('text/html') || contentType.startsWith('application/json')) throw new Error('La fonte non ha restituito un file video valido (verifica che sia in cache su AllDebrid)')
      const size = Number(response.headers.get('content-length'))
      if (size > 0 && size < 2 * 1024 * 1024 && stream.sizeBytes && stream.sizeBytes > 20 * 1024 * 1024) throw new Error('Il file non è ancora pronto in cache su AllDebrid: riprova tra poco o scegli una fonte già pronta')
      if (!response.body) throw new Error('Risposta download vuota')
      item.totalBytes = size > 0 ? size : undefined
      item.filename = buildDownloadFilename({ title: item.title, episodeLabel: item.episodeLabel, streamFilename: stream.filename, contentDisposition: response.headers.get('content-disposition'), finalUrl: response.url || stream.url, contentType })
      const dir = deps.getDownloadDir().trim() || deps.defaultDir
      await mkdir(dir, { recursive: true })
      const dest = ensureUniquePath(dir, item.filename, existsSync)
      partPath = dest + '.part'
      file = createWriteStream(partPath, { flags: 'wx' })
      await once(file, 'open')
      ownsPart = true
      const reader = response.body.getReader()
      file.on('error', (error) => { writeError = error; void reader.cancel().catch(() => {}) })
      const abort = (): void => { void reader.cancel().catch(() => {}) }
      signal.addEventListener('abort', abort, { once: true })
      const start = Date.now()
      let lastEmit = 0
      try {
        while (true) {
          if (signal.aborted) throw new Error('Annullato')
          arm()
          const { done, value } = await reader.read()
          if (signal.aborted) throw new Error('Annullato')
          if (writeError) throw writeError
          if (done) break
          if (!file.write(value)) await once(file, 'drain', { signal })
          item.downloadedBytes += value.byteLength
          item.speedBytesPerSec = Math.round(item.downloadedBytes * 1000 / Math.max(1, Date.now() - start))
          if (Date.now() - lastEmit >= 250) { lastEmit = Date.now(); emit() }
        }
      } finally { signal.removeEventListener('abort', abort); reader.releaseLock() }
      clearTimeout(idle)
      if (item.totalBytes && !response.headers.get('content-encoding') && item.downloadedBytes !== item.totalBytes) throw new Error('Download incompleto: il trasferimento si è interrotto prima della fine')
      file.end()
      await once(file, 'close', { signal }) // 'finish' is not enough: Windows needs the handle closed before rename
      if (signal.aborted) throw new Error('Annullato')
      const finalPath = await renameWithRetry(partPath, dest, dir, item.filename)
      partPath = undefined
      item.filename = finalPath.split(/[\\/]/).pop() ?? item.filename
      item.filePath = finalPath
      item.status = 'completed'
    } catch (error) {
      if (file) {
        file.destroy()
        if (!file.closed) await once(file, 'close').catch(() => {})
      }
      void response?.body?.cancel().catch(() => {})
      if (partPath && ownsPart) await rm(partPath, { force: true }).catch(() => {})
      item.status = signal.aborted && !timedOut ? 'cancelled' : 'error'
      if (item.status === 'error') {
        const code = (error as NodeJS.ErrnoException | undefined)?.code
        item.error = deps.redact(timedOut ? 'Timeout connessione AllDebrid: nessuna risposta' : (code && fsMessages[code]) || (error instanceof Error ? error.message : String(error)))
      }
    } finally {
      clearTimeout(idle)
      job.stream = undefined; job.bulkRef = undefined // drop URL/proxyHeaders from finished jobs
    }
    item.speedBytesPerSec = undefined
    emit()
  }
  const pump = (): void => {
    if (running || disposed) return
    running = true
    worker = (async () => {
      try {
        let next: Job | undefined
        while (!disposed && (next = jobs.find((job) => job.item.status === 'queued'))) await run(next)
      } finally { running = false }
    })()
  }
  const add = (request: DownloadEnqueueRequest, bulkRef?: Job['bulkRef']): DownloadItem => {
    const sourceKey = bulkRef ? undefined : streamSourceKey(request.stream, request.videoId)
    const existing = !bulkRef && jobs.find((job) => active(job.item) && (job.stream?.url === request.stream.url || job.item.sourceKey === sourceKey))
    if (existing) return { ...existing.item }
    const item: DownloadItem = { id: randomUUID(), sourceKey, title: request.title, episodeLabel: request.episodeLabel, videoId: request.videoId, addonName: request.stream.addonName, filename: buildDownloadFilename({ title: request.title, episodeLabel: request.episodeLabel, streamFilename: request.stream.filename }), status: 'queued', downloadedBytes: 0, createdAt: Date.now() }
    jobs.push({ item, stream: bulkRef ? undefined : request.stream, bulkRef, controller: new AbortController() })
    emit()
    return { ...item }
  }
  return {
    getState,
    enqueue(request: DownloadEnqueueRequest): DownloadItem { const item = add(request); pump(); return item },
    enqueueBulk(request: DownloadBulkRequest): DownloadItem[] {
      const items = request.episodes.map((ep, index) => {
        const existing = jobs.find((job) => active(job.item) && job.item.videoId === ep.videoId)
        return existing ? { ...existing.item } : add({ ...ep, metaId: request.metaId, stream: index ? request.referenceStream : request.firstEpisodeStream ?? request.referenceStream }, index ? { videoId: ep.videoId, referenceStream: request.referenceStream } : undefined)
      })
      pump(); return items
    },
    cancel(id: string): void {
      const job = jobs.find((entry) => entry.item.id === id && active(entry.item))
      if (!job) return
      job.controller.abort()
      // queued/resolving jobs have no file to clean up: mark them cancelled right away.
      if (job.item.status === 'queued' || job.item.status === 'resolving') { job.item.status = 'cancelled'; job.stream = undefined; job.bulkRef = undefined; emit() }
    },
    clearFinished(): void { for (let i = jobs.length - 1; i >= 0; i--) if (!active(jobs[i].item)) jobs.splice(i, 1); emit() },
    isManagedCompletedFile(filePath: string): boolean { return jobs.some(({ item }) => item.status === 'completed' && !!item.filePath && pathKey(item.filePath) === pathKey(filePath)) },
    removeCompletedByPath(filePath: string): void {
      let removed = false
      for (let i = jobs.length - 1; i >= 0; i--) {
        const item = jobs[i].item
        if (item.status === 'completed' && item.filePath && pathKey(item.filePath) === pathKey(filePath)) { jobs.splice(i, 1); removed = true }
      }
      if (removed) emit()
    },
    dispose(): Promise<void> { disposed = true; for (const job of jobs) if (active(job.item)) { job.controller.abort(); if (job.item.status === 'queued' || job.item.status === 'resolving') { job.item.status = 'cancelled'; job.stream = undefined; job.bulkRef = undefined } } emit(); return worker ?? Promise.resolve() }
  }
}
