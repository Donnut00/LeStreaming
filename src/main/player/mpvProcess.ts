import { EventEmitter } from 'node:events'
import { spawn, type ChildProcess } from 'node:child_process'
import type { Settings, SubStyle } from '@shared/types'
import { getMpvPath } from '../paths'

const LANG_ALIASES: Record<string, string[]> = {
  ita: ['ita', 'it'],
  it: ['ita', 'it'],
  eng: ['eng', 'en'],
  en: ['eng', 'en'],
  fra: ['fra', 'fre', 'fr'],
  fre: ['fra', 'fre', 'fr'],
  fr: ['fra', 'fre', 'fr'],
  spa: ['spa', 'es'],
  es: ['spa', 'es'],
  deu: ['deu', 'ger', 'de'],
  ger: ['deu', 'ger', 'de'],
  de: ['deu', 'ger', 'de'],
  por: ['por', 'pt'],
  pt: ['por', 'pt'],
  jpn: ['jpn', 'ja'],
  ja: ['jpn', 'ja'],
  kor: ['kor', 'ko'],
  ko: ['kor', 'ko'],
  rus: ['rus', 'ru'],
  ru: ['rus', 'ru'],
  zho: ['zho', 'chi', 'zh'],
  chi: ['zho', 'chi', 'zh'],
  zh: ['zho', 'chi', 'zh'],
  ara: ['ara', 'ar'],
  ar: ['ara', 'ar']
}

export const DEFAULT_SUB_FONT_SIZE = 38

export function expandLangList(langs: string[]): string {
  const out: string[] = []
  const seen = new Set<string>()
  for (const raw of langs) {
    const code = raw.trim().toLowerCase()
    if (!code) continue
    const expanded = LANG_ALIASES[code] ?? [code]
    for (const item of expanded) {
      if (!seen.has(item)) {
        seen.add(item)
        out.push(item)
      }
    }
  }
  return out.join(',')
}

export function hexWithOpacityToMpvColor(hex: string, opacity: number): string {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(opacity) ? opacity : 1))
  const alpha = Math.round(clamped * 255)
    .toString(16)
    .padStart(2, '0')
    .toUpperCase()
  const clean = hex.trim().replace(/^#/, '')
  let rgb = 'FFFFFF'
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    rgb = clean.toUpperCase()
  } else if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    rgb = clean
      .split('')
      .map((c) => c + c)
      .join('')
      .toUpperCase()
  }
  return `#${alpha}${rgb}`
}

export function buildSubStyleProps(style: SubStyle): Record<string, string | number> {
  const scale = Math.max(0.4, Math.min(3, Number.isFinite(style.scale) ? style.scale : 1))
  const pos = Math.max(0, Math.min(100, Number.isFinite(style.posPercent) ? style.posPercent : 95))
  const backOpacity = Math.max(0, Math.min(1, Number.isFinite(style.backOpacity) ? style.backOpacity : 0))
  const props: Record<string, string | number> = {
    'sub-font-size': DEFAULT_SUB_FONT_SIZE,
    'sub-scale': Number(scale.toFixed(2)),
    'sub-pos': Math.round(pos),
    'sub-color': hexWithOpacityToMpvColor(style.color, style.opacity),
    'sub-back-color': hexWithOpacityToMpvColor(style.backColor, backOpacity),
    'sub-border-style': backOpacity > 0 ? 'opaque-box' : 'outline-and-shadow'
  }
  return props
}

export function buildHdrProps(hdrEnabled: boolean): Record<string, string> {
  if (hdrEnabled) {
    return {
      'target-colorspace-hint': 'yes',
      'd3d11-output-csp': 'auto',
      'target-trc': 'auto',
      'tone-mapping': 'auto'
    }
  }
  return {
    'target-colorspace-hint': 'no',
    'd3d11-output-csp': 'srgb',
    'target-trc': 'gamma2.2',
    'tone-mapping': 'spline'
  }
}

export function readWindowHwnd(nativeHandle: Buffer): string {
  if (nativeHandle.length >= 8) {
    return nativeHandle.readBigUInt64LE(0).toString()
  }
  if (nativeHandle.length >= 4) {
    return nativeHandle.readUInt32LE(0).toString()
  }
  throw new Error(`Handle finestra nativo non valido (${nativeHandle.length} byte)`)
}

/** Only plain http(s) URLs may reach mpv (blocks file://, smb:// etc. from a compromised renderer). */
export function isHttpUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false
  try {
    const u = new URL(value)
    return u.protocol === 'http:' || u.protocol === 'https:'
  } catch {
    return false
  }
}

const ALLOWED_HWDEC: readonly string[] = ['auto-safe', 'd3d11va', 'no']

/** Strip URLs and credential-looking query params from text destined for UI or logs. */
export function redactSensitive(text: string): string {
  return text
    .replace(/https?:\/\/\S+/gi, '[url]')
    .replace(/\b(token|key|apikey|api_key|password)=[^&\s]+/gi, '$1=[redacted]')
}

/**
 * Frames chunked process output into complete lines and redacts each one, so a URL or token
 * split across two chunks is never exposed. A line longer than `maxLine` is dropped, unlogged.
 */
export function createLineRedactor(write: (line: string) => void, maxLine = 4096): { push(chunk: string): void; flush(): void } {
  let buffer = ''
  let skipping = false
  const emit = (raw: string): void => {
    const line = redactSensitive(raw.trim())
    if (line) write(line)
  }
  return {
    push(chunk) {
      buffer += chunk
      let index: number
      while ((index = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, index)
        buffer = buffer.slice(index + 1)
        if (skipping) skipping = false
        else if (line.length <= maxLine) emit(line)
      }
      if (buffer.length > maxLine) { buffer = ''; skipping = true }
    },
    flush() {
      if (!skipping && buffer) emit(buffer)
      buffer = ''
      skipping = false
    }
  }
}

export function buildMpvArgs(
  settings: Settings,
  hwnd: string | number | bigint,
  pipe: string
): string[] {
  const hwdec = ALLOWED_HWDEC.includes(settings.player.hwdec) ? settings.player.hwdec : 'auto-safe'
  const subDelay = Number.isFinite(settings.defaultSubDelay) ? settings.defaultSubDelay : 0
  const volume = Number.isFinite(settings.player.volume)
    ? Math.max(0, Math.min(130, Math.round(settings.player.volume)))
    : 100
  const args: string[] = [
    // Isolation: our args are authoritative (no user mpv.conf/scripts/yt-dlp/resume).
    '--no-config',
    '--ytdl=no',
    '--load-scripts=no',
    '--no-resume-playback',
    '--no-input-terminal',
    `--wid=${hwnd.toString()}`,
    `--input-ipc-server=${pipe}`,
    '--idle=yes',
    '--keep-open=yes',
    '--force-window=yes',
    '--osc=no',
    '--osd-level=0',
    '--input-default-bindings=no',
    '--input-vo-keyboard=no',
    '--cursor-autohide=no',
    '--vo=gpu-next',
    '--gpu-api=d3d11',
    `--hwdec=${hwdec}`,
    '--cache=yes',
    '--cache-pause-initial=yes',
    '--demuxer-max-bytes=512MiB',
    '--demuxer-max-back-bytes=128MiB',
    '--demuxer-readahead-secs=20',
    '--network-timeout=60',
    '--stream-lavf-o=reconnect=1,reconnect_streamed=1,reconnect_delay_max=5',
    '--sub-auto=no',
    `--volume=${volume}`,
    `--mute=${settings.player.muted === true ? 'yes' : 'no'}`,
    `--sub-delay=${subDelay}`
  ]

  const alang = expandLangList(settings.preferredAudio)
  if (alang) {
    args.push(`--alang=${alang}`)
  }

  if (settings.subsMode === 'off') {
    args.push('--sid=no')
  } else {
    const slang = expandLangList(settings.preferredSubs)
    if (slang) {
      args.push(`--slang=${slang}`)
    }
    // auto: subtitles only when the audio is not already in the preferred language.
    args.push(
      settings.subsMode === 'always'
        ? '--subs-with-matching-audio=yes'
        : '--subs-with-matching-audio=no'
    )
  }

  const subProps = buildSubStyleProps(settings.subStyle)
  for (const [key, value] of Object.entries(subProps)) {
    args.push(`--${key}=${value}`)
  }

  // Same property set at startup and at runtime (single source of truth).
  for (const [key, value] of Object.entries(buildHdrProps(settings.player.hdr))) {
    args.push(`--${key}=${value}`)
  }

  return args
}

export interface MpvCrashEvent {
  code: number | null
  signal: NodeJS.Signals | null
  /** Generic, UI-safe Italian message (never contains URLs). */
  message: string
  /** Sanitized stderr tail, for logs only. */
  detail?: string
}

export function killProcessTree(pid: number): void {
  if (process.platform === 'win32') {
    try {
      const killer = spawn('taskkill', ['/PID', String(pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true
      })
      killer.unref()
    } catch {
      // Fall back to direct kill below
    }
  }
  try {
    process.kill(pid, 'SIGKILL')
  } catch {
    // Already exited
  }
}

export class MpvProcess extends EventEmitter {
  private child: ChildProcess | null = null
  private expectedExit = false
  private stderrLines: string[] = []

  start(settings: Settings, hwnd: string | number | bigint, pipe: string, mpvPath?: string): void {
    if (this.child) {
      throw new Error('Processo mpv già avviato')
    }
    const binary = mpvPath ?? getMpvPath()
    const args = buildMpvArgs(settings, hwnd, pipe)
    if (process.env['LESTREAMING_MPV_DEBUG'] === '1') {
      args.push('--msg-level=vo=v,cplayer=v')
    }
    this.expectedExit = false
    this.stderrLines = []

    const child = spawn(binary, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true
    })
    this.child = child

    const debugMpv = process.env['LESTREAMING_MPV_DEBUG'] === '1'
    child.stdout?.setEncoding('utf8')
    const out = createLineRedactor((line) => { if (debugMpv) process.stdout.write(`[mpv:out] ${line}\n`) })
    child.stdout?.on('data', (chunk: string) => out.push(chunk))
    child.stdout?.on('end', () => out.flush())
    child.stderr?.setEncoding('utf8')
    const errLines = createLineRedactor((line) => {
      if (debugMpv) process.stderr.write(`[mpv:err] ${line}\n`)
      this.stderrLines.push(line)
      if (this.stderrLines.length > 30) this.stderrLines.shift()
    })
    child.stderr?.on('data', (chunk: string) => errLines.push(chunk))
    child.stderr?.on('end', () => errLines.flush())

    child.on('error', (err: Error) => {
      this.child = null
      if (this.expectedExit) return
      const payload: MpvCrashEvent = {
        code: null,
        signal: null,
        message: `Impossibile avviare il lettore video (${err.message}).`
      }
      this.emit('crash', payload)
    })

    child.on('exit', (code, signal) => {
      errLines.flush()
      this.child = null
      if (this.expectedExit) {
        this.emit('exit', { code, signal })
        return
      }
      const detail = this.stderrLines.slice(-2).join(' — ')
      const payload: MpvCrashEvent = {
        code,
        signal,
        message: 'Il lettore video si è chiuso in modo imprevisto. Riprova o scegli un\'altra fonte.',
        detail: detail || undefined
      }
      this.emit('crash', payload)
    })
  }

  isRunning(): boolean {
    return this.child !== null && this.child.exitCode === null && !this.child.killed
  }

  getPid(): number | undefined {
    return this.child?.pid
  }

  kill(): void {
    this.expectedExit = true
    const child = this.child
    this.child = null
    if (!child) return
    if (typeof child.pid === 'number') {
      killProcessTree(child.pid)
    }
    try {
      child.kill('SIGKILL')
    } catch {
      // Already dead
    }
  }
}
