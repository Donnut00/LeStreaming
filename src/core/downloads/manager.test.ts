import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import type { DownloadItem, StreamCandidate } from '@shared/types'
import { createDownloadManager } from './manager'

const dirs: string[] = []
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }) })
const stream = (url: string, extra: Partial<StreamCandidate> = {}): StreamCandidate => ({ url, addonName: 'Addon', title: '', resolution: '1080p', hdr: null, remux: false, languages: [], cached: true, ...extra })
function setup(fetcher: typeof fetch, findStreams = vi.fn(async (_type: string, _id: string) => [] as StreamCandidate[]), idleTimeoutMs?: number) {
  const dir = mkdtempSync(join(tmpdir(), 'downloads-')); dirs.push(dir)
  const onStateChange = vi.fn()
  const manager = createDownloadManager({ defaultDir: dir, getDownloadDir: () => '', findStreams, onStateChange, redact: (s) => s, fetcher, idleTimeoutMs })
  return { dir, manager, findStreams, onStateChange }
}
async function waitFor(get: () => boolean): Promise<void> {
  for (let i = 0; i < 200; i++) { if (get()) return; await new Promise((resolve) => setTimeout(resolve, 10)) }
  throw new Error('timeout')
}
const finished = (item: DownloadItem): boolean => ['completed', 'error', 'cancelled'].includes(item.status)

it('downloads a file atomically and deduplicates active URLs', async () => {
  const { dir, manager } = setup(async () => new Response('video'))
  const req = { title: 'Film', stream: stream('https://one.test/a') }
  const first = manager.enqueue(req)
  expect(manager.enqueue(req).id).toBe(first.id)
  await waitFor(() => finished(manager.getState().items[0]))
  const item = manager.getState().items[0]
  expect(item.status).toBe('completed')
  expect(readFileSync(item.filePath!, 'utf8')).toBe('video')
  expect(readdirSync(dir).some((name) => name.endsWith('.part'))).toBe(false)
  expect(manager.isManagedCompletedFile(item.filePath!)).toBe(true)
  manager.dispose()
})

it('removes only matching completed jobs and emits only on removal', async () => {
  const { manager, onStateChange } = setup(async () => new Response('video'))
  manager.enqueue({ title: 'Film', videoId: 'a', stream: stream('https://one.test/a') })
  manager.enqueue({ title: 'Other', videoId: 'b', stream: stream('https://one.test/b') })
  await waitFor(() => manager.getState().items.every(finished))
  const [first, second] = manager.getState().items
  onStateChange.mockClear()
  manager.removeCompletedByPath(join(first.filePath!, '..', first.filename))
  expect(manager.getState().items.map((item) => item.id)).toEqual([second.id])
  expect(onStateChange).toHaveBeenCalledTimes(1)
  manager.removeCompletedByPath(first.filePath!)
  expect(onStateChange).toHaveBeenCalledTimes(1)
  await manager.dispose()
})

it('does not forward sensitive headers across origins', async () => {
  const calls: Headers[] = []
  const { manager } = setup(async (_url, init) => {
    calls.push(new Headers(init?.headers))
    return calls.length === 1 ? new Response(null, { status: 302, headers: { location: 'https://other.test/video' } }) : new Response('video')
  })
  manager.enqueue({ title: 'Film', stream: stream('https://one.test/video', { proxyHeaders: { request: { Authorization: 'secret', 'X-Custom': 'secret', 'User-Agent': 'agent' } } }) })
  await waitFor(() => finished(manager.getState().items[0]))
  expect(calls[0].get('authorization')).toBe('secret')
  expect(calls[1].get('authorization')).toBeNull()
  expect(calls[1].get('x-custom')).toBeNull()
  expect(calls[1].get('user-agent')).toBe('agent')
  manager.dispose()
})

it('rejects HTML and short uncached clips', async () => {
  let count = 0
  const { manager } = setup(async () => ++count === 1 ? new Response('bad', { headers: { 'content-type': 'text/html' } }) : new Response('bad', { headers: { 'content-length': '3' } }))
  manager.enqueue({ title: 'one', stream: stream('https://one.test/1') })
  manager.enqueue({ title: 'two', stream: stream('https://one.test/2', { sizeBytes: 30 * 1024 * 1024 }) })
  await waitFor(() => manager.getState().items.every(finished))
  expect(manager.getState().items.map((item) => item.status)).toEqual(['error', 'error'])
  expect(manager.getState().items[1].error).toContain('cache')
  manager.dispose()
})

it('cancels a running download and removes its partial file', async () => {
  let started = false
  const { dir, manager } = setup(async () => new Response(new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array([1])); started = true } })))
  const item = manager.enqueue({ title: 'Film', stream: stream('https://one.test/video') })
  await waitFor(() => started && manager.getState().items[0].downloadedBytes > 0)
  manager.cancel(item.id)
  await waitFor(() => manager.getState().items[0].status === 'cancelled')
  expect(readdirSync(dir)).toEqual([])
  manager.dispose()
})

it('resolves bulk episodes only at their turn and continues after errors', async () => {
  const order: string[] = []
  const find = vi.fn(async (_type: string, id: string) => { order.push('resolve:' + id); if (id === '3') throw new Error('offline'); return [stream('https://one.test/' + id)] })
  const { manager } = setup(async (url) => { order.push('fetch:' + String(url)); return new Response('video') }, find)
  const items = manager.enqueueBulk({ metaId: 'm', referenceStream: stream('https://one.test/1'), episodes: ['1', '2', '3', '4'].map((videoId) => ({ videoId, title: 'Series', episodeLabel: videoId })) })
  expect(items.length).toBe(4)
  await waitFor(() => manager.getState().items.every(finished))
  expect(manager.getState().items.map((i) => i.status)).toEqual(['completed', 'completed', 'error', 'completed'])
  expect(order).toEqual(['fetch:https://one.test/1', 'resolve:2', 'fetch:https://one.test/2', 'resolve:3', 'resolve:4', 'fetch:https://one.test/4'])
  manager.dispose()
})

it('maps idle timeout to error, not cancelled', async () => {
  const { dir, manager } = setup(async () => new Response(new ReadableStream({ start(c) { c.enqueue(new Uint8Array([1])) } })), undefined, 50)
  manager.enqueue({ title: 'Film', stream: stream('https://one.test/idle') })
  await waitFor(() => finished(manager.getState().items[0]))
  expect(manager.getState().items[0].status).toBe('error')
  expect(manager.getState().items[0].error).toContain('Timeout')
  expect(readdirSync(dir)).toEqual([])
  manager.dispose()
})

it('cancels immediately while resolving', async () => {
  const { manager } = setup(async () => new Response('video'), vi.fn(() => new Promise<StreamCandidate[]>(() => {})))
  manager.enqueueBulk({ metaId: 'm', referenceStream: stream('https://one.test/ref'), episodes: ['1', '2'].map((videoId) => ({ videoId, title: 'S', episodeLabel: videoId })) })
  await waitFor(() => manager.getState().items[1].status === 'resolving')
  manager.cancel(manager.getState().items[1].id)
  expect(manager.getState().items[1].status).toBe('cancelled')
  await manager.dispose()
})

it('deduplicates bulk episodes by videoId', async () => {
  const { manager } = setup(async () => new Response('video'), vi.fn(async () => [stream('https://one.test/x')]))
  const req = { metaId: 'm', referenceStream: stream('https://one.test/1'), episodes: ['1', '2'].map((videoId) => ({ videoId, title: 'S', episodeLabel: videoId })) }
  const first = manager.enqueueBulk(req)
  const again = manager.enqueueBulk(req)
  expect(again.map((i) => i.id)).toEqual(first.map((i) => i.id))
  expect(manager.getState().items.length).toBe(2)
  await manager.dispose()
})

it('fails truncated downloads and removes the partial file', async () => {
  const { dir, manager } = setup(async () => new Response('abc', { headers: { 'content-length': '10' } }))
  manager.enqueue({ title: 'Film', stream: stream('https://one.test/trunc') })
  await waitFor(() => finished(manager.getState().items[0]))
  expect(manager.getState().items[0].status).toBe('error')
  expect(manager.getState().items[0].error).toContain('incompleto')
  expect(readdirSync(dir)).toEqual([])
  manager.dispose()
})

it('sets sourceKey without URL or headers', () => {
  const { manager } = setup(async () => new Response('video'))
  const item = manager.enqueue({ title: 'Film', videoId: 'v1', stream: stream('https://secret.test/token', { filename: ' A.mkv ', sizeBytes: 5 }) })
  expect(item.sourceKey).toBe('v1|addon|a.mkv|5')
  expect(item.sourceKey).not.toContain('secret')
  manager.dispose()
})
