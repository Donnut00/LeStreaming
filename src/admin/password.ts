export const passwordAlphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'

export function generatePassword(): string {
  const limit = 256 - 256 % passwordAlphabet.length
  let password = ''
  while (password.length < 20) {
    const bytes = crypto.getRandomValues(new Uint8Array(20))
    for (const byte of bytes) {
      if (byte < limit) password += passwordAlphabet[byte % passwordAlphabet.length]
      if (password.length === 20) break
    }
  }
  return password
}
