import * as dns from 'node:dns/promises'
import { isIP } from 'node:net'

export type LookupFn = (hostname: string) => Promise<Array<{ address: string; family: number }>>

export interface SafeFetchOptions {
  allowPrivate?: boolean
  fetcher?: typeof fetch
  lookup?: LookupFn
  maxRedirects?: number
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])
const HOP_BY_HOP_HEADERS = new Set([
  'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
  'proxy-connection', 'te', 'trailer', 'trailers', 'transfer-encoding', 'upgrade'
])
const STRIPPED_OUTBOUND_PREFIXES = ['cf-', 'x-forwarded-']
const STRIPPED_OUTBOUND_EXACT = new Set([
  ...HOP_BY_HOP_HEADERS, 'host', 'forwarded', 'x-real-ip', 'via', 'content-length'
])
const STRIPPED_ADDON_EXACT = new Set([...STRIPPED_OUTBOUND_EXACT, 'cookie', 'authorization'])

function parseIpv4(ip: string): number | null {
  const parts = ip.split('.')
  if (parts.length !== 4) return null
  let out = 0
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null
    const n = Number(part)
    if (n > 255) return null
    out = (out << 8) | n
  }
  return out >>> 0
}

function isBlockedIpv4Num(n: number): boolean {
  const a = (n >>> 24) & 0xff
  const b = (n >>> 16) & 0xff
  const c = (n >>> 8) & 0xff
  if (a === 0) return true // 0.0.0.0/8
  if (a === 10) return true // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true // 100.64.0.0/10 CGNAT
  if (a === 127) return true // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true // 169.254.0.0/16 link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true // 172.16.0.0/12 private
  if (a === 192 && b === 0 && c === 0) return true // 192.0.0.0/24
  if (a === 192 && b === 168) return true // 192.168.0.0/16 private
  if (a === 198 && (b === 18 || b === 19)) return true // 198.18.0.0/15 benchmarking
  if (a >= 224) return true // 224.0.0.0/4 multicast + 240.0.0.0/4 reserved/broadcast
  return false
}

function parseIpv6Hextets(ip: string): number[] | null {
  const clean = ip.split('%')[0].toLowerCase()
  const halves = clean.split('::')
  if (halves.length > 2) return null
  const parseSide = (side: string): number[] | null => {
    if (!side) return []
    const tokens = side.split(':')
    const out: number[] = []
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i]
      if (tok.includes('.')) {
        if (i !== tokens.length - 1) return null
        const v4 = parseIpv4(tok)
        if (v4 === null) return null
        out.push((v4 >>> 16) & 0xffff, v4 & 0xffff)
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(tok)) return null
        out.push(Number.parseInt(tok, 16))
      }
    }
    return out
  }
  const left = parseSide(halves[0])
  if (!left) return null
  if (halves.length === 1) return left.length === 8 ? left : null
  const right = parseSide(halves[1])
  if (!right) return null
  const missing = 8 - (left.length + right.length)
  if (missing < 1) return null
  return [...left, ...Array<number>(missing).fill(0), ...right]
}

export function isBlockedIp(raw: string): boolean {
  const ip = raw.trim().replace(/^\[|\]$/g, '').split('%')[0]
  const family = isIP(ip)
  if (family === 4) {
    const n = parseIpv4(ip)
    return n === null || isBlockedIpv4Num(n)
  }
  if (family === 6) {
    const h = parseIpv6Hextets(ip)
    if (!h) return true
    const isZero = h.slice(0, 7).every((x) => x === 0)
    if (isZero && (h[7] === 0 || h[7] === 1)) return true // :: and ::1
    if ((h[0] & 0xfe00) === 0xfc00) return true // fc00::/7 ULA
    if ((h[0] & 0xffc0) === 0xfe80) return true // fe80::/10 link-local
    if ((h[0] & 0xffc0) === 0xfec0) return true // fec0::/10 site-local
    if ((h[0] & 0xff00) === 0xff00) return true // ff00::/8 multicast
    if (h[0] === 0x0100 && h[1] === 0 && h[2] === 0 && h[3] === 0) return true // 100::/64 discard
    if (h[0] === 0x2001 && h[1] === 0) return true // 2001::/32 teredo
    if (h[0] === 0x2002) return isBlockedIpv4Num(((h[1] << 16) | h[2]) >>> 0) // 6to4
    // IPv4-mapped (::ffff:0:0/96) and IPv4-compatible (::/96)
    if (h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0 && (h[5] === 0xffff || h[5] === 0)) {
      return isBlockedIpv4Num(((h[6] << 16) | h[7]) >>> 0)
    }
    // NAT64 (64:ff9b::/96 and 64:ff9b:1::/48)
    if (h[0] === 0x0064 && h[1] === 0xff9b && h[4] === 0 && h[5] === 0) {
      return isBlockedIpv4Num(((h[6] << 16) | h[7]) >>> 0)
    }
    return false
  }
  return true
}

function isDangerousHeader(name: string, exact: ReadonlySet<string>): boolean {
  const lower = name.toLowerCase()
  return exact.has(lower) || STRIPPED_OUTBOUND_PREFIXES.some((p) => lower.startsWith(p))
}

function hasControlChar(s: string): boolean {
  return s.includes('\r') || s.includes('\n') || s.includes('\0')
}

export function sanitizeAddonHeaders(headers?: HeadersInit): Record<string, string> {
  const clean: Record<string, string> = {}
  if (!headers) return clean
  const entries = headers instanceof Headers
    ? headers.entries()
    : Array.isArray(headers)
      ? headers
      : Object.entries(headers)
  for (const [key, value] of entries) {
    if (typeof value !== 'string' || hasControlChar(key) || hasControlChar(value)) continue
    if (isDangerousHeader(key, STRIPPED_ADDON_EXACT)) continue
    clean[key] = value
  }
  return clean
}

function stripTransportHeaders(headers?: HeadersInit, exact: ReadonlySet<string> = STRIPPED_OUTBOUND_EXACT): Record<string, string> {
  const out: Record<string, string> = {}
  if (!headers) return out
  const entries = headers instanceof Headers
    ? headers.entries()
    : Array.isArray(headers)
      ? headers
      : Object.entries(headers)
  for (const [key, value] of entries) {
    if (typeof value !== 'string' || hasControlChar(key) || hasControlChar(value)) continue
    if (isDangerousHeader(key, exact)) continue
    out[key] = value
  }
  return out
}

function deleteHeadersCI(headers: Record<string, string>, names: ReadonlySet<string>): Record<string, string> {
  const next: Record<string, string> = {}
  for (const [key, value] of Object.entries(headers)) {
    if (!names.has(key.toLowerCase())) next[key] = value
  }
  return next
}

const defaultLookup: LookupFn = (hostname) => dns.lookup(hostname, { all: true })

async function validateTargetUrl(raw: string | URL, allowPrivate: boolean, lookup: LookupFn): Promise<URL> {
  let url: URL
  try {
    url = raw instanceof URL ? new URL(raw.href) : new URL(raw)
  } catch {
    throw new Error('URL non valido')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Protocollo non consentito')
  }
  if (url.username || url.password) {
    throw new Error('Credenziali URL non consentite')
  }
  if (allowPrivate) return url
  const host = url.hostname.replace(/^\[|\]$/g, '').replace(/\.+$/, '').toLowerCase()
  if (!host || host === 'localhost' || host.endsWith('.localhost')) throw new Error('Host non valido')
  if (isIP(host)) {
    if (isBlockedIp(host)) throw new Error('Indirizzo di rete non consentito')
    return url
  }
  // shortcut: validates DNS before fetch; node fetch does not pin socket IP when custom fetcher mocks are supported.
  const resolved = await lookup(host)
  if (!resolved.length) throw new Error('Impossibile risolvere host')
  for (const entry of resolved) {
    if (isBlockedIp(entry.address)) throw new Error('Indirizzo di rete non consentito')
  }
  return url
}

const SAFE_FETCHES = new WeakSet<typeof fetch>()

export function asSafeFetch(fetcher: typeof fetch = fetch, allowPrivate = true): typeof fetch {
  return SAFE_FETCHES.has(fetcher) ? fetcher : createSafeFetch({ allowPrivate, fetcher })
}

export function createSafeFetch(options: SafeFetchOptions = {}): typeof fetch {
  const allowPrivate = options.allowPrivate ?? false
  const maxRedirects = options.maxRedirects ?? 3
  const lookup = options.lookup ?? defaultLookup
  const transport: typeof fetch = options.fetcher ?? ((input, init) => fetch(input, init))

  const safe: typeof fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    if (input instanceof Request) {
      throw new Error('Richiesta non supportata')
    }
    const requestedRedirect = init?.redirect ?? 'follow'
    let currentUrl = await validateTargetUrl(input, allowPrivate, lookup)
    let method = (init?.method ?? 'GET').toUpperCase()
    let body = init?.body
    let headers = stripTransportHeaders(init?.headers)

    for (let hop = 0; ; hop++) {
      const response = await transport(currentUrl.href, {
        ...init,
        method,
        body,
        headers,
        redirect: 'manual'
      })
      if (!REDIRECT_STATUSES.has(response.status)) {
        if (!response.url) Object.defineProperty(response, 'url', { value: currentUrl.href })
        return response
      }
      if (requestedRedirect === 'error') {
        await response.body?.cancel().catch(() => undefined)
        throw new TypeError('Redirect disallowed')
      }
      if (requestedRedirect === 'manual') {
        if (!response.url) Object.defineProperty(response, 'url', { value: currentUrl.href })
        return response
      }
      const location = response.headers.get('location')
      await response.body?.cancel().catch(() => undefined)
      if (!location) {
        throw new Error('Reindirizzamento non valido')
      }
      if (hop >= maxRedirects) {
        throw new Error('Troppi reindirizzamenti')
      }
      const nextUrl = await validateTargetUrl(new URL(location, currentUrl), allowPrivate, lookup)
      if (nextUrl.origin !== currentUrl.origin) {
        headers = deleteHeadersCI(headers, new Set(['authorization', 'cookie']))
      }
      if (response.status === 303 || ((response.status === 301 || response.status === 302) && method === 'POST')) {
        method = 'GET'
        body = undefined
        headers = deleteHeadersCI(headers, new Set(['content-length', 'content-type']))
      }
      currentUrl = nextUrl
    }
  }
  SAFE_FETCHES.add(safe)
  return safe
}
