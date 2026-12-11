import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto'
import { isIP, SocketAddress } from 'node:net'
import { Algorithm, hash, verify } from '@node-rs/argon2'
import type { FastifyRequest } from 'fastify'
import { z } from 'zod'

export const WEB_COOKIE = '__Host-ls_session'
export const ADMIN_COOKIE = '__Host-ls_admin'
export const WEB_AGE = 30 * 24 * 60 * 60
export const ADMIN_IDLE = 30 * 60
export const cookieFlags = { httpOnly: true, secure: true, sameSite: 'strict', path: '/' } as const

export const usernameSchema = z.string().regex(/^[A-Za-z0-9._-]{1,64}$/)
export const passwordSchema = z.string().min(1).max(1024)
export const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/)
export const text = (max: number) => z.string().min(1).max(max).refine(s => !s.includes('\0') && Buffer.from(s).toString() === s)
export const hashPassword = (password: string) => hash(password, { algorithm: Algorithm.Argon2id })
export const verifyPassword = (hash: string, password: string) => verify(hash, password).catch(() => false)
export const randomToken = () => randomBytes(32).toString('base64url')
// HMAC-SHA-256 combines the token hash and server pepper without retaining the token.
export const tokenHash = (token: string, pepper: string) => createHmac('sha256', pepper).update(token).digest()
export const temporaryPassword = () => randomBytes(24).toString('base64url')

export interface Encrypted { iv: Buffer; tag: Buffer; ciphertext: Buffer }

export function encrypt(key: Buffer, aad: string, value: string): Encrypted {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv).setAAD(Buffer.from(aad))
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()])
  return { iv, tag: cipher.getAuthTag(), ciphertext }
}

export function decrypt(key: Buffer, aad: string, data: ReturnType<typeof encrypt>) {
  const cipher = createDecipheriv('aes-256-gcm', key, data.iv).setAAD(Buffer.from(aad)).setAuthTag(data.tag)
  return Buffer.concat([cipher.update(data.ciphertext), cipher.final()]).toString('utf8')
}

export function clientIp(request: FastifyRequest) {
  const ip = request.raw.socket.remoteAddress
  const cf = request.headers['cf-connecting-ip']
  const candidate = ip === '127.0.0.1' && typeof cf === 'string' && isIP(cf) ? cf : ip
  if (!candidate || !isIP(candidate)) return '0.0.0.0'
  return new SocketAddress({ address: candidate, family: isIP(candidate) === 6 ? 'ipv6' : 'ipv4' }).address
}

// shortcut: in-memory limiter, single instance; use a shared limiter before scaling out.
export function loginLimits(ipLimit: number, lockMinutes: number) {
  const ips = new Map<string, { count: number; until: number }>()
  const accounts = new Map<string, { count: number; until: number }>()
  const cooldown = lockMinutes * 60_000
  function increment(map: typeof ips, key: string, ms: number) {
    const now = Date.now()
    const entry = map.get(key)
    if (entry && entry.until > now) return ++entry.count
    map.set(key, { count: 1, until: now + ms })
    return 1
  }
  return {
    rateLimited: (ip: string) => increment(ips, ip, 60_000) > ipLimit,
    locked(name: string) {
      const entry = accounts.get(name)
      return !!entry && entry.count >= 5 && entry.until > Date.now()
    },
    fail(name: string) {
      if (increment(accounts, name, cooldown) === 5) accounts.get(name)!.until = Date.now() + cooldown
    },
    success: (name: string) => accounts.delete(name),
    prune() {
      const now = Date.now()
      for (const map of [ips, accounts]) for (const [key, entry] of map) if (entry.until <= now) map.delete(key)
    }
  }
}
