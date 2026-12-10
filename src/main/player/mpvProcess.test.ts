import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, type Settings } from '@shared/types'
import {
  buildMpvArgs,
  buildSubStyleProps,
  expandLangList,
  hexWithOpacityToMpvColor,
  isHttpUrl,
  createLineRedactor,
  readWindowHwnd,
  redactSensitive
} from './mpvProcess'

function makeSettings(overrides: Partial<Settings> = {}): Settings {
  return {
    ...structuredClone(DEFAULT_SETTINGS),
    ...overrides
  }
}

describe('expandLangList', () => {
  it('expands 3-letter codes with 2-letter aliases and deduplicates', () => {
    expect(expandLangList(['ita', 'eng'])).toBe('ita,it,eng,en')
    expect(expandLangList(['ita', 'it', 'fra', 'und'])).toBe('ita,it,fra,fre,fr,und')
  })
})

describe('hexWithOpacityToMpvColor', () => {
  it('formats #AARRGGBB accurately', () => {
    expect(hexWithOpacityToMpvColor('#ffffff', 1)).toBe('#FFFFFFFF')
    expect(hexWithOpacityToMpvColor('#000000', 0)).toBe('#00000000')
    expect(hexWithOpacityToMpvColor('#000000', 0.5)).toBe('#80000000')
    expect(hexWithOpacityToMpvColor('#ff0', 1)).toBe('#FFFFFF00')
  })
})

describe('buildSubStyleProps', () => {
  it('uses opaque-box when backOpacity > 0 and outline-and-shadow when 0', () => {
    const withBox = buildSubStyleProps({
      scale: 1.2,
      posPercent: 90,
      color: '#FFFFFF',
      opacity: 1,
      backColor: '#000000',
      backOpacity: 0.6
    })
    expect(withBox['sub-border-style']).toBe('opaque-box')
    expect(withBox['sub-scale']).toBe(1.2)
    expect(withBox['sub-pos']).toBe(90)
    expect(withBox['sub-color']).toBe('#FFFFFFFF')
    expect(withBox['sub-back-color']).toBe('#99000000')
    expect(withBox['sub-font-size']).toBe(38)

    const noBox = buildSubStyleProps({
      scale: 1.0,
      posPercent: 95,
      color: '#FFE600',
      opacity: 0.8,
      backColor: '#000000',
      backOpacity: 0
    })
    expect(noBox['sub-border-style']).toBe('outline-and-shadow')
    expect(noBox['sub-color']).toBe('#CCFFE600')
    expect(noBox['sub-back-color']).toBe('#00000000')
  })
})

describe('buildMpvArgs', () => {
  it('builds expected flags when HDR is enabled', () => {
    const settings = makeSettings({
      preferredAudio: ['ita', 'eng'],
      preferredSubs: ['ita'],
      player: { ...DEFAULT_SETTINGS.player, hdr: true, hwdec: 'd3d11va', volume: 90 }
    })
    const pipe = String.raw`\\.\pipe\lestreaming-mpv-1-1`
    const args = buildMpvArgs(settings, '123456', pipe)

    expect(args).toContain('--wid=123456')
    expect(args).toContain(`--input-ipc-server=${pipe}`)
    expect(args).toContain('--vo=gpu-next')
    expect(args).toContain('--gpu-api=d3d11')
    expect(args).toContain('--hwdec=d3d11va')
    expect(args).toContain('--cache=yes')
    expect(args).toContain('--demuxer-max-bytes=512MiB')
    expect(args).toContain('--demuxer-readahead-secs=20')
    expect(args).toContain('--network-timeout=60')
    expect(args).toContain('--alang=ita,it,eng,en')
    expect(args).toContain('--slang=ita,it')
    expect(args).toContain('--sub-auto=no')
    expect(args).toContain('--target-colorspace-hint=yes')
    expect(args).not.toContain('--tone-mapping=spline')
    expect(args).toContain('--sub-border-style=opaque-box')
  })

  it('enables spline tone-mapping when HDR is disabled and disables subs when subsMode is off', () => {
    const settings = makeSettings({
      subsMode: 'off',
      subStyle: { ...DEFAULT_SETTINGS.subStyle, backOpacity: 0 },
      player: { ...DEFAULT_SETTINGS.player, hdr: false }
    })
    const args = buildMpvArgs(settings, 987654, String.raw`\\.\pipe\test`)

    expect(args).toContain('--target-colorspace-hint=no')
    expect(args).toContain('--tone-mapping=spline')
    expect(args).toContain('--sid=no')
    expect(args.some((a) => a.startsWith('--slang='))).toBe(false)
    expect(args).toContain('--sub-border-style=outline-and-shadow')
    // Same HDR property set as the runtime toggle (#14)
    expect(args).toContain('--d3d11-output-csp=srgb')
    expect(args).toContain('--target-trc=gamma2.2')
  })

  it('isolates mpv from user config/scripts/ytdl and hardens networking (#16, #17)', () => {
    const args = buildMpvArgs(makeSettings(), 1, 'pipe')
    for (const flag of [
      '--no-config',
      '--ytdl=no',
      '--load-scripts=no',
      '--no-resume-playback',
      '--network-timeout=60',
      '--demuxer-max-back-bytes=128MiB',
      '--cache-pause-initial=yes',
      '--stream-lavf-o=reconnect=1,reconnect_streamed=1,reconnect_delay_max=5'
    ]) {
      expect(args).toContain(flag)
    }
  })

  it('maps subsMode to --subs-with-matching-audio (#11)', () => {
    expect(buildMpvArgs(makeSettings({ subsMode: 'auto' }), 1, 'p')).toContain(
      '--subs-with-matching-audio=no'
    )
    expect(buildMpvArgs(makeSettings({ subsMode: 'always' }), 1, 'p')).toContain(
      '--subs-with-matching-audio=yes'
    )
    const off = buildMpvArgs(makeSettings({ subsMode: 'off' }), 1, 'p')
    expect(off).toContain('--sid=no')
    expect(off.some((a) => a.startsWith('--subs-with-matching-audio'))).toBe(false)
  })

  it('persists mute and sanitizes invalid hwdec/sub-delay/volume (#13, #17)', () => {
    const bad = makeSettings({
      defaultSubDelay: Number.NaN,
      player: {
        ...DEFAULT_SETTINGS.player,
        hwdec: 'bogus' as never,
        volume: Number.NaN,
        muted: true
      }
    })
    const args = buildMpvArgs(bad, 1, 'p')
    expect(args).toContain('--hwdec=auto-safe')
    expect(args).toContain('--sub-delay=0')
    expect(args).toContain('--volume=100')
    expect(args).toContain('--mute=yes')
  })
})

describe('isHttpUrl', () => {
  it('accepts only http(s) URLs (#25)', () => {
    expect(isHttpUrl('https://a.b/c.mkv')).toBe(true)
    expect(isHttpUrl('http://a.b')).toBe(true)
    expect(isHttpUrl('file:///C:/x.mkv')).toBe(false)
    expect(isHttpUrl('smb://x/y')).toBe(false)
    expect(isHttpUrl('nonsense')).toBe(false)
    expect(isHttpUrl(undefined)).toBe(false)
  })
})

describe('redactSensitive', () => {
  it('removes URLs and credential query params (#15)', () => {
    const out = redactSensitive(
      'Failed to open https://cdn.example.com/f.mkv?token=abc123&x=1 then key=zzz'
    )
    expect(out).not.toContain('example.com')
    expect(out).not.toContain('abc123')
    expect(out).not.toContain('zzz')
    expect(out).toContain('[url]')
  })
})

describe('createLineRedactor (N09)', () => {
  it('redacts per complete line, so a URL or token split across chunks never leaks', () => {
    const lines: string[] = []
    const framer = createLineRedactor((line) => lines.push(line))
    framer.push('Opening https://cdn.example.com/a/sec')
    framer.push('ret/f.mkv?tok')
    framer.push('en=abc123 done\nnext line key=zz')
    framer.push('zz\r\n')
    framer.flush()
    expect(lines).toEqual(['Opening [url] done', 'next line key=[redacted]'])
    expect(lines.join('')).not.toMatch(/example|secret|abc123|zzzz/)
  })

  it('drops over-long lines instead of buffering or logging them', () => {
    const lines: string[] = []
    const framer = createLineRedactor((line) => lines.push(line), 20)
    framer.push('x'.repeat(50))
    framer.push('tail\nok\n')
    expect(lines).toEqual(['ok'])
  })
})

describe('readWindowHwnd', () => {
  it('reads 64-bit and 32-bit native HWND buffers', () => {
    const buf64 = Buffer.alloc(8)
    buf64.writeBigUInt64LE(0x001a052cn, 0)
    expect(readWindowHwnd(buf64)).toBe(String(0x001a052c))

    const buf32 = Buffer.alloc(4)
    buf32.writeUInt32LE(0x00040100, 0)
    expect(readWindowHwnd(buf32)).toBe(String(0x00040100))
  })
})
