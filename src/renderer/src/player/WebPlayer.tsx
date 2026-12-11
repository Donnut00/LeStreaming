import { useRef, useState } from 'react'
import { getWebPlayerSession } from '../lib/webApi'
import { predictWebPlayback } from './webPlayback'

export function WebPlayer(): JSX.Element {
  const session = getWebPlayerSession()
  const video = useRef<HTMLVideoElement>(null)
  const [problem, setProblem] = useState(() => {
    if (!session) return null
    const name = [session.stream.filename, session.stream.title, session.stream.codec, session.stream.audio].filter(Boolean).join(' ')
    const filename = session.stream.filename ?? ''
    const mime = /\.mp4$/i.test(filename) ? 'video/mp4' : /\.webm$/i.test(filename) ? 'video/webm' : undefined
    return predictWebPlayback(name, mime, (type) => document.createElement('video').canPlayType(type))
  })
  if (!session) return <main className="p-8"><a href="#/">Torna alla home</a><p>Nessun video selezionato.</p></main>
  const save = (): void => {
    const el = video.current
    if (el && Number.isFinite(el.duration) && el.duration > 0 && el.currentTime / el.duration >= 0.9) {
      void window.api.libraryMarkWatched(session.metaId, session.videoId).catch(() => {})
    }
  }
  const download = (): void => {
    const url = URL.createObjectURL(new Blob([`#EXTM3U\n${session.stream.url}\n`], { type: 'audio/x-mpegurl' }))
    const a = document.createElement('a'); a.href = url; a.download = 'video.m3u'; a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return (
    <main className="flex min-h-screen flex-col bg-black text-white">
      <header className="flex items-center gap-4 p-6">
        <button className="min-h-[44px] rounded-lg bg-white/10 px-4" onClick={() => { save(); void window.api.playerClose() }}>Indietro</button>
        <h1 className="text-xl font-semibold">{session.title}</h1>
      </header>
      <div className="relative flex flex-1 items-center justify-center">
        <video ref={video} className="max-h-[80vh] w-full" controls autoPlay={!problem} src={problem ? undefined : session.stream.url}
          onLoadedMetadata={(e) => { if (session.startAtSec) e.currentTarget.currentTime = session.startAtSec }}
          onPause={save} onEnded={save} onError={() => setProblem('sconosciuto')} />
        {problem && <section role="alert" className="absolute mx-6 max-w-xl rounded-xl border border-white/20 bg-[#141416] p-6">
          <h2 className="text-xl font-semibold">Questo file non si può riprodurre nel browser (formato {problem}).</h2>
          <p className="mt-3 text-white/70">Puoi aprirlo con un programma esterno oppure provare comunque.</p>
          <div className="mt-5 flex flex-wrap gap-3">
            <button className="min-h-[44px] rounded-lg bg-emerald-500 px-4 font-semibold text-black" onClick={download}>Apri in VLC o mpv</button>
            <button className="min-h-[44px] rounded-lg bg-white/10 px-4" onClick={() => void navigator.clipboard.writeText(session.stream.url)}>Copia link</button>
            <button className="min-h-[44px] rounded-lg bg-white/10 px-4" onClick={() => setProblem(null)}>Prova comunque</button>
          </div>
        </section>}
      </div>
    </main>
  )
}
