import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AlertTriangle, Loader2, Play, SearchX } from 'lucide-react'
import { it } from '@shared/i18n/it'
import type { Episode, MediaType, PlayRequest, StreamCandidate } from '@shared/types'
import { api, errorMessage } from '../../lib/api'
import { mergeUniqueStreams, streamBadges } from '../../lib/streamBadges'
import { createStreamRequestId, matchesStreamPartial } from '../../lib/streamSearch'
import { Modal } from '../../components/ui/Modal'
import { Button } from '../../components/ui/Button'
import { Badge } from '../../components/ui/Badge'

export interface PlayTarget {
  metaId: string
  type: MediaType
  videoId: string
  title: string
  episode?: Episode
  startAtSec?: number
  /** 'auto' starts the best source after 3 s; 'choose' always shows the list. */
  mode: 'auto' | 'choose'
}

type Phase = 'searching' | 'countdown' | 'choose' | 'none' | 'error' | 'opening'

const COUNTDOWN_SEC = 3

export function PlayFlowModal({ target, onClose }: { target: PlayTarget; onClose: () => void }): JSX.Element {
  const navigate = useNavigate()
  const [phase, setPhase] = useState<Phase>('searching')
  const [streams, setStreams] = useState<StreamCandidate[]>([])
  const [searchingMore, setSearchingMore] = useState(false)
  const [seconds, setSeconds] = useState(COUNTDOWN_SEC)
  const [message, setMessage] = useState('')
  const [hasDebrid, setHasDebrid] = useState<boolean | null>(null)
  const [retryTick, setRetryTick] = useState(0)
  const mountedRef = useRef(true)
  const searchSeqRef = useRef(0)
  const phaseRef = useRef<Phase>(phase)
  phaseRef.current = phase

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  useEffect(() => {
    let active = true
    api()
      .secretsHas('debrid:alldebrid')
      .then((s) => active && setHasDebrid(s.exists))
      .catch(() => active && setHasDebrid(null))
    return () => {
      active = false
    }
  }, [])

  const open = useCallback(
    async (stream: StreamCandidate): Promise<void> => {
      setPhase('opening')
      const request: PlayRequest = {
        metaId: target.metaId,
        type: target.type,
        videoId: target.videoId,
        title: target.title,
        episode: target.episode,
        stream,
        startAtSec: target.startAtSec && target.startAtSec > 0 ? target.startAtSec : undefined
      }
      try {
        await api().playerOpen(request)
        if (mountedRef.current) onClose()
      } catch (e) {
        if (!mountedRef.current) return
        setMessage(`${it.play.openError} ${errorMessage(e, '')}`.trim())
        setPhase('choose')
      }
    },
    [target, onClose]
  )

  // Search for sources with per-invocation isolation and immediate partial results.
  useEffect(() => {
    const mySeq = ++searchSeqRef.current
    const requestId = createStreamRequestId()
    let cancelled = false
    let finished = false
    setPhase('searching')
    setStreams([])
    setSearchingMore(true)
    setMessage('')

    const off = window.api.on('streams:partial', (p) => {
      if (cancelled || finished || searchSeqRef.current !== mySeq) return
      if (!matchesStreamPartial(p, target.videoId, requestId) || p.streams.length === 0) return
      setStreams((prev) => mergeUniqueStreams(prev, p.streams))
      if (target.mode === 'choose' && phaseRef.current === 'searching') {
        setPhase('choose')
      }
    })

    api()
      .streamsFind(target.type, target.videoId, requestId)
      .then((list) => {
        if (cancelled || searchSeqRef.current !== mySeq) return
        finished = true
        setSearchingMore(false)
        if (phaseRef.current === 'opening') return
        setStreams(list)
        if (list.length === 0) {
          setPhase('none')
        } else if (target.mode === 'auto' && phaseRef.current !== 'choose') {
          setSeconds(COUNTDOWN_SEC)
          setPhase('countdown')
        } else {
          setPhase('choose')
        }
      })
      .catch((e) => {
        if (cancelled || searchSeqRef.current !== mySeq) return
        finished = true
        setSearchingMore(false)
        if (phaseRef.current === 'opening') return
        setMessage(errorMessage(e))
        setPhase('error')
      })

    return () => {
      cancelled = true
      off()
    }
  }, [target, retryTick])

  // 3 second countdown, then play the best source.
  useEffect(() => {
    if (phase !== 'countdown') return
    if (seconds <= 0) {
      if (streams[0]) void open(streams[0])
      return
    }
    const t = setTimeout(() => setSeconds((s) => s - 1), 1000)
    return () => clearTimeout(t)
  }, [phase, seconds, streams, open])

  return (
    <Modal open title={phase === 'choose' ? it.play.chooseTitle : target.title} onClose={onClose} wide={phase === 'choose'} locked={phase === 'opening'}>
      {phase === 'searching' && (
        <div className="flex flex-col items-center gap-4 py-6 text-center" role="status">
          <Loader2 className="h-14 w-14 animate-spin text-accent" />
          <div className="text-2xl font-bold">{it.play.searching}</div>
          <p className="text-lg text-text-muted">{it.play.searchingBody}</p>
          {streams.length > 0 && (
            <>
              <div className="text-lg font-semibold text-good">{it.play.found(streams.length)}</div>
              <Button onClick={() => setPhase('choose')}>{it.play.showPartialNow}</Button>
            </>
          )}
          <Button variant="ghost" onClick={onClose}>{it.common.cancel}</Button>
        </div>
      )}

      {phase === 'countdown' && streams[0] && (
        <div className="flex flex-col items-center gap-5 py-4 text-center" role="status">
          <div className="text-6xl font-extrabold tabular-nums text-accent">{Math.max(seconds, 1)}</div>
          <div className="text-2xl font-bold">{it.play.starting}</div>
          <div className="flex flex-wrap justify-center gap-1.5">
            {streamBadges(streams[0]).map((b) => <Badge key={b.key} label={b.label} tone={b.tone} />)}
          </div>
          <div className="mt-2 flex flex-wrap justify-center gap-3">
            <Button size="lg" variant="primary" icon={<Play className="h-6 w-6 fill-current" />} onClick={() => void open(streams[0])}>
              {it.play.startNow}
            </Button>
            <Button size="lg" onClick={() => setPhase('choose')}>{it.play.chooseMyself}</Button>
          </div>
        </div>
      )}

      {phase === 'opening' && (
        <div className="flex flex-col items-center gap-4 py-8 text-center" role="status">
          <Loader2 className="h-14 w-14 animate-spin text-accent" />
          <div className="text-2xl font-bold">{it.common.loading}</div>
        </div>
      )}

      {phase === 'choose' && (
        <div>
          <p className="mb-4 text-base text-text-muted">{it.play.chooseHelp}</p>
          {searchingMore && (
            <div className="mb-4 flex items-center gap-3 rounded-xl bg-white/5 px-4 py-3 text-base text-text-muted" role="status">
              <Loader2 className="h-5 w-5 animate-spin text-accent" />
              {it.play.searchingMore}
            </div>
          )}
          {message && (
            <div className="mb-4 flex items-center gap-3 rounded-xl bg-red-500/15 p-4 text-lg text-red-200">
              <AlertTriangle className="h-6 w-6 shrink-0" /> {message}
            </div>
          )}
          <ul className="flex max-h-[55vh] flex-col gap-3 overflow-y-auto pr-1">
            {streams.map((s, i) => (
              <li key={`${s.url}-${i}`}>
                <button
                  type="button"
                  onClick={() => void open(s)}
                  className={`flex w-full flex-col gap-2 rounded-2xl p-4 text-left transition hover:bg-white/15 ${i === 0 ? 'bg-surface-2 ring-2 ring-good/60' : 'bg-surface-2'}`}
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    {i === 0 && !searchingMore && <Badge label={it.play.recommended} tone="ready" />}
                    {streamBadges(s).map((b) => <Badge key={b.key} label={b.label} tone={b.tone} />)}
                  </div>
                  <div className="flex items-center justify-between gap-3 text-base text-text-muted">
                    <span className="line-clamp-1 break-all">{s.filename ?? s.title}</span>
                    <span className="shrink-0 font-semibold text-text-primary">{s.addonName || it.play.unknownName}</span>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {phase === 'none' && (
        <div className="flex flex-col items-center gap-4 py-4 text-center">
          <SearchX className="h-14 w-14 text-text-muted" />
          <div className="text-2xl font-bold">{it.play.noneTitle}</div>
          <p className="text-xl leading-relaxed">
            {hasDebrid === false ? it.play.noneBody : it.play.noneBodyConfigured}
          </p>
          <p className="text-base text-text-muted">{it.play.noneHelp}</p>
          <div className="mt-2 flex flex-wrap justify-center gap-3">
            {hasDebrid === false ? (
              <Button variant="primary" size="lg" onClick={() => { onClose(); navigate('/settings/debrid') }}>
                {it.play.goSettings}
              </Button>
            ) : (
              <Button variant="primary" size="lg" onClick={() => setRetryTick((t) => t + 1)}>
                {it.common.retry}
              </Button>
            )}
            <Button size="lg" onClick={onClose}>{it.common.close}</Button>
          </div>
        </div>
      )}

      {phase === 'error' && (
        <div className="flex flex-col items-center gap-4 py-4 text-center">
          <AlertTriangle className="h-14 w-14 text-amber-400" />
          <div className="text-2xl font-bold">{it.play.errorTitle}</div>
          <p className="text-lg text-text-muted">{message}</p>
          <div className="mt-2 flex flex-wrap justify-center gap-3">
            <Button variant="primary" size="lg" onClick={() => setRetryTick((t) => t + 1)}>
              {it.common.retry}
            </Button>
            <Button size="lg" onClick={onClose}>{it.common.close}</Button>
          </div>
        </div>
      )}
    </Modal>
  )
}
