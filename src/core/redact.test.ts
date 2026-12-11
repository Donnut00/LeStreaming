import { expect, it } from 'vitest'
import { createRedactor, manifestSecrets, redactWith } from './redact'

it('masks secrets, encoded variants and base URLs in nested payloads (N04)', () => {
  const redact = redactWith(['KEY12345', 'https://t.test/alldebrid=KEY12345'])
  expect(redact({ a: ['see https://t.test/alldebrid=KEY12345/manifest.json', 'x=KEY12345&y'], n: 3 })).toEqual({ a: ['see ***/manifest.json', 'x=***&y'], n: 3 })
  expect(redactWith([])({ a: 'unchanged' })).toEqual({ a: 'unchanged' })
})

it('collects configured manifest base URLs and secret-store values', async () => {
  const redact = await createRedactor({
    registry: { list: async () => [{ manifestUrl: 'https://t.test/cfg=PRIVATE1/manifest.json' } as never] },
    secrets: { get: (key) => key === 'aiostreams:uuid' ? 'uuid-secret-1' : null }
  }).current()
  expect(redact('desc https://t.test/cfg=PRIVATE1 and uuid-secret-1')).toBe('desc *** and ***')
})

it('does not treat public, unconfigured manifest origins as secrets', () => {
  expect(manifestSecrets('https://v3-cinemeta.strem.io/manifest.json')).toEqual([])
  expect(manifestSecrets('https://torrentio.strem.fun/alldebrid=KEY123456/manifest.json')).toEqual([
    'https://torrentio.strem.fun/alldebrid=KEY123456/manifest.json',
    'https://torrentio.strem.fun/alldebrid=KEY123456'
  ])
})
