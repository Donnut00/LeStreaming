import { expect, test, vi } from 'vitest'
import { decrypt, encrypt, loginLimits } from '../src/security'

test('AES-GCM rejects ciphertext moved to another user or secret name', () => {
  const key = Buffer.alloc(32, 7)
  const stored = encrypt(key, 'alice|tmdb:apiKey', 'fake-key')
  expect(decrypt(key, 'alice|tmdb:apiKey', stored)).toBe('fake-key')
  expect(() => decrypt(key, 'bob|tmdb:apiKey', stored)).toThrow()
  expect(() => decrypt(key, 'alice|trakt:clientSecret', stored)).toThrow()
})

test('the five-failure lock lasts a full cooldown from the fifth failure', () => {
  const clock = vi.spyOn(Date, 'now').mockReturnValue(0)
  try {
    const limits = loginLimits(10, 15)
    for (let i = 0; i < 4; i++) limits.fail('alice')
    expect(limits.locked('alice')).toBe(false)
    clock.mockReturnValue(60_000)
    limits.fail('alice')
    clock.mockReturnValue(959_999)
    expect(limits.locked('alice')).toBe(true)
    expect(limits.locked('bob')).toBe(false)
    clock.mockReturnValue(960_000)
    expect(limits.locked('alice')).toBe(false)
  } finally { clock.mockRestore() }
})

test('trusts CF-Connecting-IP only for loopback or TRUSTED_PROXY_CIDRS peers (sec#3)', async () => {
  const { clientIp, parseTrustedProxyCidrs } = await import('../src/security')
  const fakeReq = (remoteAddress: string, cf?: string) => ({
    raw: { socket: { remoteAddress } },
    headers: cf ? { 'cf-connecting-ip': cf } : {}
  }) as never

  expect(clientIp(fakeReq('127.0.0.1', '198.51.100.9'))).toBe('198.51.100.9')
  expect(clientIp(fakeReq('::1', '198.51.100.9'))).toBe('198.51.100.9')
  expect(clientIp(fakeReq('::ffff:172.18.0.2', '198.51.100.9'))).toBe('198.51.100.9')
  expect(clientIp(fakeReq('172.16.5.4', '198.51.100.9'))).toBe('198.51.100.9')
  expect(clientIp(fakeReq('192.0.2.5', '198.51.100.9'))).toBe('192.0.2.5')
  const custom = parseTrustedProxyCidrs('10.0.0.0/8')
  expect(clientIp(fakeReq('10.1.2.3', '198.51.100.9'), custom)).toBe('198.51.100.9')
  expect(clientIp(fakeReq('172.16.5.4', '198.51.100.9'), custom)).toBe('172.16.5.4')
})

test('loginLimits logs one summary line per minute per rate-limited IP on prune (sec#4)', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  try {
    const limits = loginLimits(2, 15)
    expect(limits.rateLimited('192.0.2.10')).toBe(false)
    expect(limits.rateLimited('192.0.2.10')).toBe(false)
    expect(limits.rateLimited('192.0.2.10')).toBe(true)
    expect(limits.rateLimited('192.0.2.10')).toBe(true)
    expect(limits.rateLimited('192.0.2.11')).toBe(false)
    limits.prune()
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0][0]).toContain('192.0.2.10')
    expect(warn.mock.calls[0][0]).toContain('2')
    limits.prune()
    expect(warn).toHaveBeenCalledTimes(1)
  } finally { warn.mockRestore() }
})
