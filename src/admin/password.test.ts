import { describe, expect, it, vi } from 'vitest'
import { generatePassword, passwordAlphabet } from './password'

describe('generatePassword', () => {
  it('uses cryptographic randomness to generate distinct passwords from the alphabet', () => {
    const random = vi.spyOn(crypto, 'getRandomValues')
    const math = vi.spyOn(Math, 'random')
    try {
      const first = generatePassword()
      const second = generatePassword()
      expect(first.length).toBeGreaterThanOrEqual(16)
      expect([...first].every(char => passwordAlphabet.includes(char))).toBe(true)
      expect(first).not.toBe(second)
      expect(random).toHaveBeenCalled()
      expect(math).not.toHaveBeenCalled()
    } finally { random.mockRestore(); math.mockRestore() }
  })
})
