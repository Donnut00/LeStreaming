import { useCallback, useEffect, useRef, useState } from 'react'
import type { SubtitleCandidate } from '@shared/types'
import { getWebPlayerSession } from '../lib/webApi'
import { predictWebPlayback } from './webPlayback'
import { shouldSaveProgress, srtToVtt } from './webPlayerLogic'

export function WebPlayer(): JSX.Element {
  const session = getWebPlayerSession()
  const video = useRef<HTMLVideoElement>(null)
  const [resume, setResume] = useState<number | null>(null)
  const [subtitles, setSubtitles] = useState<SubtitleCandidate[]>([])
  const [selected, setSelected] = useState('')
  const [delay, setDelay] = useState(0)
  const [track, setTrack] = useState('')
  const [subError, setSubError] = useState(false)
  const [problem, setProblem] = useState(() => {
    if (!session) return null
    const name = [session.stream.filename, session.stream.title, session.stream.codec, session.stream.audio].filter(Boolean).join(' ')
    const filename = session.stream.filename ?? ''
    const mime = /\.mp4$/i.test(filename) ? 'video/mp4' : /\.webm$/i.test(filename) ? 'video/webm' : undefined
    return predictWebPlayback(name, mime, (type) => document.createElement('video').canPlayType(type))
  })
  const save = useCallback((): void => {
    const el = video.current
    if (!session || !el || !shouldSaveProgress(el.currentTime, el.duration)) return
    void window.api.librarySaveProgress({ metaId: session.metaId, videoId: session.videoId, type: session.type, positionSec: el.currentTime, durationSec: el.duration, updatedAt: Date.now() }).catch(() => {})
  }, [session])
  useEffect(() => {
    if (!session) return
    let cancelled = false
    void window.api.subtitlesFind({ type: session.type, videoId: session.videoId, streamUrl: session.stream.url, videoHash: session.stream.videoHash, videoSize: session.stream.videoSize, filename: session.stream.filename }).then((items) => { if (!cancelled) setSubtitles(items) }).catch(() => { if (!cancelled) setSubError(true) })
    void window.api.libraryGetProgressForMeta(session.metaId).then((items) => {
      const pos = session.startAtSec ?? items.find((item) => item.videoId === session.videoId)?.positionSec
      if (!cancelled) setResume(pos ?? 0)
    }).catch(() => { if (!cancelled) setResume(0) })
    const timer = window.setInterval(() => { if (video.current && !video.current.paused) save() }, 10000)
    const hide = (): void => { if (document.visibilityState === 'hidden') save() }
    window.addEventListener('pagehide', save)
    document.addEventListener('visibilitychange', hide)
    return () => { cancelled = true; clearInterval(timer); window.removeEventListener('pagehide', save); document.removeEventListener('visibilitychange', hide); save() }
  }, [session, save])
  useEffect(() => {
    const item = subtitles.find((sub) => sub.id === selected)
    setTrack(''); setSubError(false)
    if (!item) return
    let cancelled = false
    let objectUrl = ''
    const isVtt = /\.vtt(?:$|[?#])/i.test(item.filename ?? item.url)
    if (isVtt && delay === 0) setTrack(item.url)
    else void fetch(item.url).then((res) => { if (!res.ok) throw new Error('subtitle'); return res.text() }).then((text) => {
      if (!cancelled) { objectUrl = URL.createObjectURL(new Blob([srtToVtt(text, delay)], { type: 'text/vtt' })); setTrack(objectUrl) }
    }).catch(() => { if (!cancelled) setSubError(true) })
    return () => { cancelled = true; if (objectUrl) URL.revokeObjectURL(objectUrl) }
  }, [selected, delay, subtitles])
  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      if (e.target instanceof HTMLElement && /^(INPUT|SELECT|BUTTON|TEXTAREA)$/.test(e.target.tagName)) return
      const el = video.current
      if (!el) return
      if (e.key === ' ') { e.preventDefault(); if (el.paused) void el.play(); else el.pause() }
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); el.currentTime = Math.max(0, Math.min(el.duration || Infinity, el.currentTime + (e.key === 'ArrowLeft' ? -10 : 10))) }
      else if (e.key.toLowerCase() === 'm') el.muted = !el.muted
      else if (e.key.toLowerCase() === 'f') { if (document.fullscreenElement) void document.exitFullscreen(); else void el.requestFullscreen() }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  if (!session) return <main className="p-8"><a href="#/">Torna alla home</a><p>Nessun video selezionato.</p></main>
  const download = (): void => {
    const url = URL.createObjectURL(new Blob([`#EXTM3U\n${session.stream.url}\n`], { type: 'audio/x-mpegurl' }))
    const a = document.createElement('a'); a.href = url; a.download = 'video.m3u'; a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return (
    <main className="flex min-h-screen flex-col bg-black text-white">
      <header className="flex items-center gap-4 p-6"><button className="min-h-[44px] rounded-lg bg-white/10 px-4" onClick={() => { save(); void window.api.playerClose() }}>Indietro</button><h1 className="text-xl font-semibold">{session.title}</h1></header>
      <div className="relative flex flex-1 items-center justify-center">
        {resume !== null && <video ref={video} className={problem ? 'hidden' : 'max-h-[80vh] w-full'} controls autoPlay={!problem} src={problem ? undefined : session.stream.url} onLoadedMetadata={(e) => { if (resume > 0) e.currentTarget.currentTime = Math.min(resume, e.currentTarget.duration || resume) }} onPause={save} onSeeked={save} onEnded={save} onError={() => setProblem('sconosciuto')}>
          {track && <track key={track} src={track} kind="subtitles" label="Sottotitoli" srcLang="it" default onError={() => setSubError(true)} />}
        </video>}
        {problem && <section role="alert" className="absolute mx-6 max-w-xl rounded-xl border border-white/20 bg-[#141416] p-6"><h2 className="text-xl font-semibold">Questo file non si può riprodurre nel browser (formato {problem}).</h2><p className="mt-3 text-white/70">Puoi aprirlo con un programma esterno oppure provare comunque.</p><div className="mt-5 flex flex-wrap gap-3"><button className="min-h-[44px] rounded-lg bg-emerald-500 px-4 font-semibold text-black" onClick={download}>Apri in VLC o mpv</button><button className="min-h-[44px] rounded-lg bg-white/10 px-4" onClick={() => void navigator.clipboard.writeText(session.stream.url)}>Copia link</button><button className="min-h-[44px] rounded-lg bg-white/10 px-4" onClick={() => setProblem(null)}>Prova comunque</button></div></section>}
      </div>
      <div className="flex flex-wrap items-center gap-3 p-6"><label htmlFor="subtitles">Sottotitoli</label><select id="subtitles" className="min-h-[44px] rounded-lg bg-[#1c1c1f] px-3" value={selected} onChange={(e) => setSelected(e.target.value)}><option value="">Disattivati</option>{subtitles.map((sub) => <option key={sub.id} value={sub.id}>{sub.label ?? sub.lang}</option>)}</select><div className="flex items-center gap-3"><button className="min-h-[44px] rounded-lg bg-white/10 px-4" onClick={() => setDelay((d) => d - 0.5)}>−0,5 s</button><span>Ritardo: {delay} s</span><button className="min-h-[44px] rounded-lg bg-white/10 px-4" onClick={() => setDelay((d) => d + 0.5)}>+0,5 s</button></div>{subError && <p role="status">Sottotitoli non disponibili nel browser</p>}</div>
    </main>
  )
}
