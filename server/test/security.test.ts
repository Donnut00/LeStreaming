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
