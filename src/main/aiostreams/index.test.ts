import { expect, test, vi } from 'vitest'
import { DEFAULT_SETTINGS, type SecretKey, type Settings } from '@shared/types'
import { createAioStreams, migrateLegacyAioUuid } from './index'

function setup(options: { putStatus?: number; body?: Record<string, unknown> } = {}) {
  let settings: Settings = structuredClone(DEFAULT_SETTINGS)
  const values = new Map<SecretKey, string>([['debrid:alldebrid', 'synthetic-key']])
  const installFromUrl = vi.fn(async () => ({ id: 'aio-addon' }) as never)
  const requests: Request[] = []
  let created = 0
  const body = options.body ?? { presets: [], services: [{ id: 'another-service', enabled: false }] }
  const aio = createAioStreams({
    settings: { get: () => settings, update: (patch) => { settings = { ...settings, aiostreams: { ...settings.aiostreams, ...patch.aiostreams } }; return settings }, flush: async () => {}, peekLegacyAioUuid: () => null, clearLegacyAioUuid: () => {} },
    secrets: { get: (key) => values.get(key) ?? null, set: async (key, value) => { values.set(key, value); return { exists: true, masked: null } }, has: () => ({ exists: false, masked: null }), clear: async (key) => { values.delete(key) }, flush: async () => {} },
    registry: { installFromUrl }, fetcher: async (input, init) => {
      const request = new Request(input, init)
      requests.push(request)
      if (request.method === 'POST') return Response.json({ success: true, data: { uuid: `id-${++created}`, encryptedPassword: 'encrypted' } }, { status: 201 })
      if (request.method === 'GET') return Response.json({ success: true, data: { userData: body } })
      if (options.putStatus) return Response.json({ success: false }, { status: options.putStatus })
      return Response.json({ success: true })
    }
  })
  return { aio, values, installFromUrl, requests, body, settings: () => settings, setInstance: (instance: string) => { settings = { ...settings, aiostreams: { ...settings.aiostreams, instance } } }, setIncludeUncached: (includeUncached: boolean) => { settings = { ...settings, sources: { includeUncached } } } }
}

test('creates a remote config, installs it, updates it and refreshes the AllDebrid key; uuid stays in the secret store (core#5)', async () => {
  const { aio, values, installFromUrl, requests, body, settings } = setup()
  const state = await aio.provision({ metadata: {}, config: body })
  expect(state).toMatchObject({ configured: true, hasPassword: true })
  expect(JSON.stringify(state)).not.toContain('id-1')
  expect(JSON.stringify(settings().aiostreams)).not.toContain('id-1')
  expect(values.get('aiostreams:uuid')).toBe('id-1')
  expect(values.get('aiostreams:password')?.length).toBeGreaterThan(32)
  expect(installFromUrl).toHaveBeenCalledTimes(1)
  expect(await requests[0].json()).toMatchObject({ config: { services: [...body.services as unknown[], { id: 'alldebrid', enabled: true, credentials: { apiKey: 'synthetic-key' } }] } })
  expect(await aio.provision(body)).toMatchObject({ configured: true })
  values.set('debrid:alldebrid', 'changed-key')
  await aio.refresh()
  expect(requests.map((request) => request.method)).toEqual(['POST', 'PUT', 'GET', 'PUT'])
  expect(requests[1].headers.get('authorization')).toBe(`Basic ${Buffer.from(`id-1:${values.get('aiostreams:password')}`).toString('base64')}`)
  expect(await requests[3].json()).toMatchObject({ config: { services: [...body.services as unknown[], { credentials: { apiKey: 'changed-key' } }] } })
})

test('changing instance creates a new user with POST and replaces the previous addon (core#2)', async () => {
  const { aio, installFromUrl, requests, body, setInstance, values } = setup()
  await aio.provision(body)
  setInstance('https://aiostreams.viren070.me')
  await aio.provision(body)
  expect(requests.map((request) => `${request.method} ${new URL(request.url).host}`)).toEqual(['POST aiostreams.elfhosted.com', 'POST aiostreams.viren070.me'])
  expect(values.get('aiostreams:uuid')).toBe('id-2')
  expect(installFromUrl).toHaveBeenLastCalledWith(expect.stringContaining('aiostreams.viren070.me'), { replaceId: 'aio-addon' })
})

test('a rejected PUT (user gone) falls back to creating a new user (core#2)', async () => {
  const { aio, requests, body, values } = setup({ putStatus: 401 })
  await aio.provision(body)
  await aio.provision(body)
  expect(requests.map((request) => request.method)).toEqual(['POST', 'PUT', 'POST'])
  expect(values.get('aiostreams:uuid')).toBe('id-2')
})

test('updates the AllDebrid service in place, keeping its other properties (core#12)', async () => {
  const existing = { id: 'alldebrid', enabled: false, passthrough: true, credentials: { apiKey: 'old', extra: 'keep' } }
  const config = { services: [existing, { id: 'other' }] }
  const { aio, requests } = setup({ body: config })
  await aio.provision(config)
  expect(((await requests[0].json()) as { config: unknown }).config).toEqual({ services: [{ id: 'alldebrid', enabled: true, passthrough: true, credentials: { apiKey: 'synthetic-key', extra: 'keep' } }, { id: 'other' }] })
  await aio.refresh()
  expect(((await requests[2].json()) as { config: unknown }).config).toEqual({ services: [{ id: 'alldebrid', enabled: true, passthrough: true, credentials: { apiKey: 'synthetic-key', extra: 'keep' } }, { id: 'other' }] })
})

test('migrates a legacy settings uuid into the secret store once (core#5)', async () => {
  const values = new Map<SecretKey, string>()
  let legacy: string | null = 'legacy-uuid'
  const take = vi.fn(() => legacy)
  const update = vi.fn()
  const store = { set: async (key: SecretKey, value: string) => { values.set(key, value); return { exists: true, masked: null } } }
  const settings = { peekLegacyAioUuid: take, clearLegacyAioUuid: () => { legacy = null }, update, flush: async () => {}, get: () => ({ ...DEFAULT_SETTINGS, aiostreams: { ...DEFAULT_SETTINGS.aiostreams, instance: 'https://x.test' } }) }
  await migrateLegacyAioUuid(settings, store)
  await migrateLegacyAioUuid(settings, store)
  expect(values.get('aiostreams:uuid')).toBe('legacy-uuid')
  expect(update).toHaveBeenCalledTimes(1)
  expect(update).toHaveBeenCalledWith({ aiostreams: { configured: true, provisionedInstance: 'https://x.test' } })
})

test('keeps the legacy uuid when the secret store fails and migrates it on the next launch (N02)', async () => {
  let legacy: string | null = 'legacy-uuid'
  const values = new Map<SecretKey, string>()
  let available = false
  const store = { set: async (key: SecretKey, value: string) => { if (!available) throw new Error('unavailable'); values.set(key, value); return { exists: true, masked: null } } }
  const settings = { peekLegacyAioUuid: () => legacy, clearLegacyAioUuid: () => { legacy = null }, update: vi.fn(), flush: async () => {}, get: () => ({ ...DEFAULT_SETTINGS, aiostreams: { ...DEFAULT_SETTINGS.aiostreams, instance: 'https://x.test' } }) }
  await expect(migrateLegacyAioUuid(settings, store)).rejects.toThrow()
  expect(legacy).toBe('legacy-uuid')
  available = true
  await migrateLegacyAioUuid(settings, store)
  expect(values.get('aiostreams:uuid')).toBe('legacy-uuid')
  expect(legacy).toBeNull()
})

test('re-provisions with a new user when the stored credentials are incomplete (N07)', async () => {
  for (const missing of ['aiostreams:password', 'aiostreams:encryptedPassword'] as const) {
    const { aio, requests, body, values } = setup()
    await aio.provision(body)
    values.delete(missing)
    await aio.provision(body)
    expect(requests.map((request) => request.method)).toEqual(['POST', 'POST'])
    expect(values.get('aiostreams:uuid')).toBe('id-2')
    expect(values.get('aiostreams:password')).toBeTruthy()
  }
})

test('drops disabled presets and presets the instance refuses, then creates the user (ElfHosted import)', async () => {
  const { DEFAULT_SETTINGS: defaults } = await import('@shared/types')
  let settings = structuredClone(defaults)
  const values = new Map<SecretKey, string>([['debrid:alldebrid', 'synthetic-key']])
  const sent: Array<Array<string>> = []
  const aio = createAioStreams({
    settings: { get: () => settings, update: (patch) => { settings = { ...settings, aiostreams: { ...settings.aiostreams, ...patch.aiostreams } }; return settings }, flush: async () => {}, peekLegacyAioUuid: () => null, clearLegacyAioUuid: () => {} },
    secrets: { get: (key) => values.get(key) ?? null, set: async (key, value) => { values.set(key, value); return { exists: true, masked: null } }, has: () => ({ exists: false, masked: null }), clear: async (key) => { values.delete(key) }, flush: async () => {} },
    registry: { installFromUrl: async () => ({ id: 'aio-addon' }) as never },
    fetcher: async (input, init) => {
      const request = new Request(input, init)
      const { config } = await request.json() as { config: { presets: Array<{ options: { name: string } }> } }
      const names = config.presets.map((preset) => preset.options.name)
      sent.push(names)
      if (names.includes('Torrentio')) return Response.json({ success: false, error: { code: 'USER_INVALID_CONFIG', message: 'Addon Torrentio AD is disabled: Private instances only' } }, { status: 400 })
      return Response.json({ success: true, data: { uuid: 'u1', encryptedPassword: 'e1' } }, { status: 201 })
    }
  })
  const config = { presets: [
    { type: 'torrentio', enabled: true, options: { name: 'Torrentio' } },
    { type: 'comet', enabled: true, options: { name: 'Comet' } },
    { type: 'ai-search', enabled: false, options: { name: 'AI Search' } }
  ] }
  const state = await aio.provision(config)
  expect(sent).toEqual([['Torrentio', 'Comet'], ['Comet']])
  expect(state).toMatchObject({ configured: true, skippedPresets: ['Torrentio'] })
})

test('surfaces the server validation message when nothing can be pruned', async () => {
  const { DEFAULT_SETTINGS: defaults } = await import('@shared/types')
  let settings = structuredClone(defaults)
  const aio = createAioStreams({
    settings: { get: () => settings, update: (patch) => { settings = { ...settings, aiostreams: { ...settings.aiostreams, ...patch.aiostreams } }; return settings }, flush: async () => {}, peekLegacyAioUuid: () => null, clearLegacyAioUuid: () => {} },
    secrets: { get: (key) => (key === 'debrid:alldebrid' ? 'synthetic-key' : null), set: async () => ({ exists: true, masked: null }), has: () => ({ exists: false, masked: null }), clear: async () => {}, flush: async () => {} },
    registry: { installFromUrl: async () => ({ id: 'aio-addon' }) as never },
    fetcher: async () => Response.json({ success: false, error: { code: 'USER_INVALID_CONFIG', message: 'formatter: Invalid input see https://secret.example/x' } }, { status: 400 })
  })
  await expect(aio.provision({ presets: [] })).rejects.toThrow(/Il server risponde: formatter: Invalid input see \*\*\*/)
})

test('overrides excludeUncached=false on provision and refresh when sources.includeUncached is true, and preserves original value when false', async () => {
  const body = { presets: [], services: [], excludeUncached: true }
  const { aio, requests, setIncludeUncached } = setup({ body })

  await aio.provision(body)
  expect(((await requests[0].json()) as { config: { excludeUncached?: boolean } }).config.excludeUncached).toBe(true)

  setIncludeUncached(true)
  await aio.provision(body)
  expect(((await requests[1].json()) as { config: { excludeUncached?: boolean } }).config.excludeUncached).toBe(false)

  await aio.refresh()
  expect(((await requests[3].json()) as { config: { excludeUncached?: boolean } }).config.excludeUncached).toBe(false)

  setIncludeUncached(false)
  await aio.refresh()
  expect(((await requests[5].json()) as { config: { excludeUncached?: boolean } }).config.excludeUncached).toBe(true)
})
