import { expect, test, vi } from 'vitest'
import { DEFAULT_SETTINGS, type SecretKey } from '@shared/types'
import { createAioStreams } from './index'

test('creates a remote config, installs it, updates it and refreshes the AllDebrid key', async () => {
  let settings = structuredClone(DEFAULT_SETTINGS)
  const values = new Map<SecretKey, string>([['debrid:alldebrid', 'synthetic-key']])
  const installFromUrl = vi.fn()
  const requests: Request[] = []
  const body = { presets: [], services: [{ id: 'another-service', enabled: false }] }
  const aio = createAioStreams({ settings: { get: () => settings, update: (patch) => { settings = { ...settings, aiostreams: { ...settings.aiostreams, ...patch.aiostreams } }; return settings }, flush: async () => {} }, secrets: { get: (key) => values.get(key) ?? null, set: async (key, value) => { values.set(key, value); return { exists: true, masked: null } }, has: () => ({ exists: false, masked: null }), clear: async (key) => { values.delete(key) } }, registry: { installFromUrl }, fetcher: async (input, init) => {
    const request = new Request(input, init)
    requests.push(request)
    if (request.method === 'POST') return Response.json({ success: true, data: { uuid: 'mock-id', encryptedPassword: 'encrypted' } }, { status: 201 })
    if (request.method === 'GET') return Response.json({ success: true, data: { userData: body } })
    return Response.json({ success: true })
  } })
  expect(await aio.provision({ metadata: {}, config: body })).toMatchObject({ uuid: 'mock-id', hasPassword: true })
  expect(values.get('aiostreams:password')?.length).toBeGreaterThan(32)
  expect(installFromUrl).toHaveBeenCalledTimes(1)
  expect(await requests[0].json()).toMatchObject({ config: { services: [...body.services, { id: 'alldebrid', enabled: true, credentials: { apiKey: 'synthetic-key' } }] } })
  expect(await aio.provision(body)).toMatchObject({ uuid: 'mock-id' })
  values.set('debrid:alldebrid', 'changed-key')
  await aio.refresh()
  expect(requests.map((request) => request.method)).toEqual(['POST', 'PUT', 'GET', 'PUT'])
  expect(requests[1].headers.get('authorization')).toBe(`Basic ${Buffer.from(`mock-id:${values.get('aiostreams:password')}`).toString('base64')}`)
  expect(await requests[3].json()).toMatchObject({ config: { services: [...body.services, { credentials: { apiKey: 'changed-key' } }] } })
})
