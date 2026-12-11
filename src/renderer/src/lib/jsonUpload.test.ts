import { describe, expect, it } from 'vitest'
import { readJsonUpload } from './jsonUpload'

describe('readJsonUpload', () => {
  it('rejects oversized and invalid JSON', async () => {
    await expect(readJsonUpload({ size: 2 * 1024 * 1024 + 1 } as File)).rejects.toThrow('2 MB')
    await expect(readJsonUpload({ size: 3, text: async () => 'bad' } as File)).rejects.toThrow('JSON valido')
  })
  it('parses valid JSON', async () => {
    await expect(readJsonUpload({ size: 2, text: async () => '{}' } as File)).resolves.toEqual({})
  })
})
