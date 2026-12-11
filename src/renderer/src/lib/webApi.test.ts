import { afterEach, describe, expect, it, vi } from 'vitest'
import { createWebApi } from './webApi'

afterEach(() => vi.unstubAllGlobals())

describe('web API', () => {
  it('sends RPC arguments with CSRF protection', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify(['ok']), { status: 200 }))
    vi.stubGlobal('fetch', fetch)
    const api = createWebApi()
    expect(await api.addonsList()).toEqual(['ok'])
    expect(fetch).toHaveBeenCalledWith('/api/rpc/addonsList', expect.objectContaining({
      method: 'POST', credentials: 'same-origin', headers: expect.objectContaining({ 'X-LeStreaming': '1' }), body: '{"args":[]}'
    }))
  })
  it('emits logged-out after a 401', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 401 })))
    const api = createWebApi()
    const cb = vi.fn()
    api.on('auth:changed', cb)
    await expect(api.addonsList()).rejects.toThrow()
    expect(cb).toHaveBeenCalledWith({ status: 'logged-out' })
  })
})
