import { describe, expect, it, vi } from 'vitest'
import { createSafeFetch, isBlockedIp, sanitizeAddonHeaders } from './safeFetch'

describe('safeFetch SSRF protection', () => {
  it('blocks loopback, private, link-local, CGNAT, ULA, multicast, metadata and mapped IPv6 addresses', () => {
    for (const ip of [
      '0.0.0.0', '127.0.0.1', '127.255.0.1', '10.0.0.1', '172.16.0.1', '172.31.255.254',
      '192.168.1.1', '169.254.169.254', '100.64.0.1', '100.127.255.254', '224.0.0.1', '255.255.255.255',
      '::', '::1', 'fc00::1', 'fd12:3456::1', 'fe80::1', 'ff02::1',
      '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:169.254.169.254', '::ffff:192.168.1.1', '::ffff:10.0.0.5'
    ]) {
      expect(isBlockedIp(ip), ip).toBe(true)
    }
    for (const ip of ['93.184.216.34', '1.1.1.1', '8.8.8.8', '172.15.255.255', '172.32.0.1', '2606:4700:4700::1111']) {
      expect(isBlockedIp(ip), ip).toBe(false)
    }
  })

  it('rejects non-http(s) protocols, credentials in URL, and DNS resolving to loopback/private (DNS rebinding style)', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response('ok'))
    const safe = createSafeFetch({
      fetcher,
      lookup: async (host) => {
        if (host === 'rebind.test') return [{ address: '127.0.0.1', family: 4 }]
        if (host === 'mixed.test') return [{ address: '93.184.216.34', family: 4 }, { address: '10.0.0.2', family: 4 }]
        return [{ address: '93.184.216.34', family: 4 }]
      }
    })

    await expect(safe('file:///etc/passwd')).rejects.toThrow()
    await expect(safe('https://user:pass@public.test/')).rejects.toThrow()
    await expect(safe('http://127.0.0.1:4100/admin')).rejects.toThrow()
    await expect(safe('http://[::ffff:127.0.0.1]/')).rejects.toThrow()
    await expect(safe('https://rebind.test/secret')).rejects.toThrow()
    await expect(safe('https://mixed.test/secret')).rejects.toThrow()
    expect(fetcher).not.toHaveBeenCalled()

    const res = await safe('https://public.test/ok')
    expect(res.status).toBe(200)
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(fetcher.mock.calls[0]?.[1]?.redirect).toBe('manual')
  })

  it('re-validates redirect hops (max 3) and rejects redirects to private IPs', async () => {
    const lookup = async (host: string) => {
      if (host === 'internal.test') return [{ address: '169.254.169.254', family: 4 }]
      return [{ address: '93.184.216.34', family: 4 }]
    }
    const hopFetcher = vi.fn<typeof fetch>(async (url) => {
      const href = String(url)
      if (href === 'https://start.test/1') return new Response(null, { status: 302, headers: { location: 'https://hop.test/2' } })
      if (href === 'https://hop.test/2') return new Response(null, { status: 302, headers: { location: 'https://internal.test/latest' } })
      return new Response('should-not-reach')
    })
    const safe = createSafeFetch({ fetcher: hopFetcher, lookup })
    await expect(safe('https://start.test/1')).rejects.toThrow()
    expect(hopFetcher).toHaveBeenCalledTimes(2)

    let count = 0
    const tooMany = vi.fn<typeof fetch>(async () => new Response(null, { status: 302, headers: { location: `https://hop.test/${++count}` } }))
    await expect(createSafeFetch({ fetcher: tooMany, lookup })('https://hop.test/0')).rejects.toThrow()
    expect(tooMany).toHaveBeenCalledTimes(4)
  })

  it('allows LAN/loopback when allowPrivate=true (desktop policy)', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response('lan-ok'))
    const desktopSafe = createSafeFetch({ allowPrivate: true, fetcher })
    const res = await desktopSafe('http://192.168.1.50:8080/manifest.json')
    expect(res.status).toBe(200)
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('strips hop-by-hop and dangerous headers from addon-provided headers', () => {
    const clean = sanitizeAddonHeaders({
      Host: 'admin.arsenale.uk',
      'CF-Connecting-IP': '1.2.3.4',
      'X-Forwarded-For': '1.2.3.4',
      Cookie: 'session=abc',
      Authorization: 'Bearer secret',
      Connection: 'keep-alive',
      'Proxy-Authorization': 'Basic x',
      'User-Agent': 'LeStreaming/1.0',
      Range: 'bytes=0-10'
    })
    expect(clean).toEqual({ 'User-Agent': 'LeStreaming/1.0', Range: 'bytes=0-10' })
  })
})
