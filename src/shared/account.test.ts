import { describe, expect, it } from 'vitest'
import { avatarInitial, passwordChangeError } from './account'

const u = (displayName: string, username = 'user') => ({ displayName, username })

describe('avatarInitial', () => {
  it('uses one uppercase letter, never two words', () => {
    expect(avatarInitial(u('Mario Rossi'))).toBe('M')
    expect(avatarInitial(u('mario'))).toBe('M')
    expect(avatarInitial(u('   luigi'))).toBe('L')
  })
  it('falls back to the username when the nickname is blank', () => {
    expect(avatarInitial(u('  ', 'anna'))).toBe('A')
  })
  it('is safe for accents and emoji (whole code point)', () => {
    expect(avatarInitial(u('élodie'))).toBe('É')
    expect(avatarInitial(u('😀 Fun'))).toBe('😀')
  })
})

describe('passwordChangeError', () => {
  it('checks rules in order', () => {
    expect(passwordChangeError('', 'abcdef', 'abcdef')).toMatch(/attuale/)
    expect(passwordChangeError('old', 'abc', 'abc')).toBe('Almeno 6 caratteri')
    expect(passwordChangeError('old', 'abcdef', 'abcdeg')).toBe('Le password non coincidono')
    expect(passwordChangeError('abcdef', 'abcdef', 'abcdef')).toBe('La nuova password deve essere diversa da quella attuale')
    expect(passwordChangeError('old', 'abcdef', 'abcdef')).toBeNull()
  })
})
