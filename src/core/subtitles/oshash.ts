import { sanitizeAddonHeaders } from '../http/safeFetch'
import { httpUrl } from '../streams/labels'

const CHUNK = 65_536
const fail = (): Error => new Error('Impossibile calcolare il codice del video')
// `Content-Encoding: identity` is valid and means "not compressed".
const encoded = (headers: Headers): boolean => {
  const value = headers.get('content-encoding')?.trim().toLowerCase()
  return !!value && value !== 'identity'
}

export async function computeOsHash(url: string, fetcher: typeof fetch = fetch, extraHeaders: Record<string, string> = {}): Promise<{ videoHash: string; videoSize: number }> {
  if (!httpUrl(url)) throw fail()
  const signal = AbortSignal.timeout(8_000)
  const headers = { ...sanitizeAddonHeaders(extraHeaders), 'Accept-Encoding': 'identity' }
  // Resolver URLs (e.g. /resolve/alldebrid/...) redirect to a CDN: probe once, then read the ranges from the final URL.
  let target = url
  const redirectedTo = (response: Response): void => { target = httpUrl(response.url) ?? target }
  const head = await fetcher(url, { method: 'HEAD', signal, headers }).catch(() => null)
  if (head?.ok) redirectedTo(head)
  const sizeHeader = head?.ok && !encoded(head.headers) ? head.headers.get('content-length') : null
  let size = Number(sizeHeader)
  if (!Number.isSafeInteger(size) || size <= 0) {
    const probe = await fetcher(target, { headers: { ...headers, Range: 'bytes=0-0' }, signal })
    redirectedTo(probe)
    const range = /^bytes 0-0\/(\d+)$/.exec(probe.headers.get('content-range') ?? '')
    await probe.body?.cancel()
    size = probe.status === 206 && range ? Number(range[1]) : 0
  }
  if (!Number.isSafeInteger(size) || size < 2 * CHUNK) throw fail()
  const read = async (start: number): Promise<ArrayBuffer> => {
    const end = start + CHUNK - 1
    const result = await fetcher(target, { headers: { ...headers, Range: `bytes=${start}-${end}` }, signal })
    if (result.status !== 206 || result.headers.get('content-range') !== `bytes ${start}-${end}/${size}` || encoded(result.headers)) {
      await result.body?.cancel()
      throw fail()
    }
    const reader = result.body?.getReader()
    if (!reader) throw fail()
    const bytes = new Uint8Array(CHUNK)
    let offset = 0
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        if (offset + value.length > CHUNK) throw fail()
        bytes.set(value, offset)
        offset += value.length
      }
    } finally { await reader.cancel().catch(() => undefined) }
    if (offset !== CHUNK) throw fail()
    return bytes.buffer
  }
  const ranges = await Promise.all([read(0), read(size - CHUNK)])
  let sum = BigInt(size)
  for (const range of ranges) {
    const view = new DataView(range)
    for (let i = 0; i < CHUNK; i += 8) sum += view.getBigUint64(i, true)
  }
  return { videoHash: BigInt.asUintN(64, sum).toString(16).padStart(16, '0'), videoSize: size }
}
