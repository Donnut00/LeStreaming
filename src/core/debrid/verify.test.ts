import { expect, test } from 'vitest'
import { verifyAllDebrid } from './verify'

test('authenticates with a Bearer header and normalizes premium timestamps for the UI', async () => {
  const result = await verifyAllDebrid('test-token', async (input, init) => {
    const request = new Request(input, init)
    expect(request.headers.get('authorization')).toBe('Bearer test-token')
    expect(request.url).toBe('https://api.alldebrid.com/v4/user?agent=lestreaming')
    return Response.json({ status: 'success', data: { user: { username: 'name', isPremium: true, premiumUntil: '1545757200' } } })
  })
  expect(result).toEqual({ ok: true, username: 'name', isPremium: true, premiumUntil: 1545757200000 })
})
