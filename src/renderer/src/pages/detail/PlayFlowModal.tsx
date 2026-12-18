import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AlertTriangle, Loader2, SearchX } from 'lucide-react'
import { it } from '@shared/i18n/it'
import { streamSourceKey, type Episode, type MediaType, type PlayRequest, type StreamCandidate } from '@shared/types'
import { api, errorMessage } from '../../lib/api'
import { episodeCode } from '../../lib/episodes'
import { getPreviousSource, savePreviousSource } from '../../lib/previousSource'
import { mergeUniqueStreams } from '../../lib/streamBadges'
import { createStreamRequestId, matchesStreamPartial } from '../../lib/streamSearch'
import { useSettings } from '../../store/settingsStore'
import { useDownloadsStore } from '../../store/downloadsStore'
import { toast } from '../../store/toastStore'
import { Badge } from '../../components/ui/Badge'
import { Modal } from '../../components/ui/Modal'
import { Button } from '../../components/ui/Button'
import { Skeleton } from '../../components/ui/Skeleton'
import { SourceList } from './SourceList'

export interface PlayTarget {
  metaId: string
  type: MediaType
  videoId: string
  title: string
  episode?: Episode
  startAtSec?: number
  runtimeMin?: number
  bulk?: { seriesTitle: string; episodes: Episode[] }
}

type Phase = 'searching' | 'choose' | 'none' | 'error' | 'opening'

export function PlayFlowModal({ target, onClose, onBulkStarted }: { target: PlayTarget; onClose: () => void; onBulkStarted?: () => void }): JSX.Element {
  const navigate = useNavigate()
  const includeUncached = useSettings((s) => s.settings.sources.includeUncached)
  const [phase, setPhase] = useState<Phase>('searching')
  const [streams, setStreams] = useState<StreamCandidate[]>([])
  const [searchingMore, setSearchingMore] = useState(false)
  const [selectedAddon, setSelectedAddon] = useState<string | null>(null)
  const downloadItems = useDownloadsStore((s) => s.items)
  useEffect(() => useDownloadsStore.getState().init(), [])
  const [message, setMessage] = useState('')
  const [hasDebrid, setHasDebrid] = useState<boolean | null>(null)
  const [retryTick, setRetryTick] = useState(0)
  const mountedRef = useRef(true)
  const searchSeqRef = useRef(0)
  const openingRef = useRef(false)
  const previousSource = useMemo(
    () => (target.type === 'series' ? getPreviousSource(target.metaId) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [target.type, target.metaId, target.videoId]
  )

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
      if (openingRef.current) return
      openingRef.current = true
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
        if (target.type === 'series') savePreviousSource(target.metaId, stream)
        if (mountedRef.current) onClose()
      } catch (e) {
        if (!mountedRef.current) return
        openingRef.current = false
        setMessage(`${it.play.openError} ${errorMessage(e, '')}`.trim())
        setPhase('choose')
      }
    },
    [target, onClose]
  )

  const handleDownload = useCallback(
    async (stream: StreamCandidate): Promise<void> => {
      try {
        await api().downloadsEnqueue({
          title: target.title,
          episodeLabel: target.episode ? episodeCode(target.episode) : undefined,
          metaId: target.metaId,
          videoId: target.videoId,
          stream
        })
        toast.info(it.downloads.started)
      } catch (e) {
        toast.error(errorMessage(e))
      }
    },
    [target]
  )

  const handleBulkStart = useCallback(
    async (stream: StreamCandidate): Promise<void> => {
      if (!target.bulk || openingRef.current) return
      openingRef.current = true
      setPhase('opening')
      try {
        await api().downloadsEnqueueBulk({
          metaId: target.metaId,
          referenceStream: stream,
          firstEpisodeStream: stream,
          episodes: target.bulk.episodes.map((ep) => ({
            videoId: ep.id,
            title: `${target.bulk!.seriesTitle} · ${episodeCode(ep)}`,
            episodeLabel: episodeCode(ep)
          }))
        })
        toast.info(`${it.downloads.bulkStarted} (${target.bulk.episodes.length})`)
        if (mountedRef.current) {
          onBulkStarted?.()
          onClose()
        }
      } catch (e) {
        if (!mountedRef.current) return
        openingRef.current = false
        setMessage(errorMessage(e))
        setPhase('choose')
      }
    },
    [target, onClose, onBulkStarted]
  )

  // Search for sources with per-invocation isolation and immediate partial results.
  useEffect(() => {
    const mySeq = ++searchSeqRef.current
    const requestId = createStreamRequestId()
    let cancelled = false
    let finished = false
    setPhase('searching')
    setStreams([])
    setSelectedAddon(null)
    setSearchingMore(true)
    setMessage('')

    const off = window.api.on('streams:partial', (p) => {
      if (cancelled || finished || searchSeqRef.current !== mySeq) return
      if (!matchesStreamPartial(p, target.videoId, requestId) || p.streams.length === 0) return
      setStreams((prev) => mergeUniqueStreams(prev, p.streams))
      setPhase((current) => current === 'searching' ? 'choose' : current)
    })

    api()
      .streamsFind(target.type, target.videoId, requestId)
      .then((list) => {
        if (cancelled || searchSeqRef.current !== mySeq) return
        finished = true
        setSearchingMore(false)
        if (openingRef.current) return
        setStreams(list)
        setPhase(list.length === 0 ? 'none' : 'choose')
      })
      .catch((e) => {
        if (cancelled || searchSeqRef.current !== mySeq) return
        finished = true
        setSearchingMore(false)
        if (openingRef.current) return
        setMessage(errorMessage(e))
        setPhase('error')
      })

    return () => {
      cancelled = true
      off()
    }
  }, [target, retryTick])

  const isBulk = Boolean(target.bulk)

  return (
    <Modal open title={isBulk ? it.downloads.bulkChooseTitle : it.play.chooseTitle} onClose={onClose} wide locked={phase === 'opening'}>
      <p className="-mt-3 mb-4 break-words text-sm text-ink-muted">
        {isBulk ? target.bulk!.seriesTitle : target.title}
      </p>
      {phase === 'searching' && (
        <div className="border-t border-line pt-4" role="status">
          <p className="font-semibold">{it.play.searching}</p>
          <p className="mb-4 text-sm text-ink-muted">{it.play.searchingBody}</p>
          <div className="grid gap-2" aria-hidden="true">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
          <Button className="mt-3" variant="ghost" onClick={onClose}>{it.common.cancel}</Button>
        </div>
      )}

      {phase === 'opening' && (
        <div className="flex items-center gap-3 border-t border-line py-6" role="status">
          <Loader2 className="h-5 w-5 motion-safe:animate-spin" aria-hidden="true" />
          <p className="font-semibold">{it.common.loading}</p>
        </div>
      )}

      {phase === 'choose' && (
        <div className="border-t border-line pt-4">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <p className="max-w-[65ch] text-sm text-ink-muted">
              {isBulk ? it.downloads.bulkChooseHelp : it.play.chooseHelp}
            </p>
            {target.bulk && <Badge label={it.downloads.bulkCount(target.bulk.episodes.length)} tone="lang" />}
          </div>
          {searchingMore && (
            <div className="mb-3 flex items-center gap-2 text-sm text-ink-muted" role="status">
              <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" />
              {it.play.searchingMore}
            </div>
          )}
          {message && (
            <div role="alert" className="mb-4 flex items-center gap-3 rounded-lg border border-semantic-danger/30 bg-semantic-danger/10 p-3 text-sm text-semantic-danger">
              <AlertTriangle className="h-5 w-5 shrink-0" aria-hidden="true" /> {message}
            </div>
          )}
          <SourceList
            streams={streams}
            selectedAddon={selectedAddon}
            onSelectAddon={setSelectedAddon}
            searchingMore={searchingMore}
            runtimeMin={target.runtimeMin}
            previousSource={previousSource}
            primaryIcon={isBulk ? 'download' : 'play'}
            onPlay={(stream) => void (isBulk ? handleBulkStart(stream) : open(stream))}
            onDownload={isBulk ? undefined : (stream) => void handleDownload(stream)}
            downloadStatus={(stream) => {
              const status = [...downloadItems].reverse().find((item) => item.sourceKey === streamSourceKey(stream, target.videoId))?.status
              return status === 'error' || status === 'cancelled' ? undefined : status
            }}
            showUncachedHint={!includeUncached}
            onOpenSettings={() => { onClose(); navigate('/settings/playback') }}
          />
        </div>
      )}

      {phase === 'none' && (
        <div className="flex flex-col items-center gap-3 border-t border-line px-2 py-6 text-center">
          <span className="grid h-12 w-12 place-items-center rounded-lg bg-elevated text-ink-muted">
            <SearchX className="h-6 w-6" aria-hidden="true" />
          </span>
          <h3 className="text-xl font-semibold">{it.play.noneTitle}</h3>
          <p className="max-w-[52ch] text-ink-muted">
            {hasDebrid === false ? it.play.noneBody : it.play.noneBodyConfigured}
          </p>
          <p className="text-sm text-ink-muted">{it.play.noneHelp}</p>
          <div className="mt-2 flex flex-wrap justify-center gap-2">
            {hasDebrid === false ? (
              <Button variant="primary" onClick={() => { onClose(); navigate('/settings/debrid') }}>
                {it.play.goSettings}
              </Button>
            ) : (
              <Button variant="primary" onClick={() => setRetryTick((t) => t + 1)}>
                {it.common.retry}
              </Button>
            )}
            <Button onClick={onClose}>{it.common.close}</Button>
          </div>
        </div>
      )}

      {phase === 'error' && (
        <div className="flex flex-col items-center gap-3 border-t border-line px-2 py-6 text-center">
          <span className="grid h-12 w-12 place-items-center rounded-lg bg-elevated text-semantic-warn">
            <AlertTriangle className="h-6 w-6" aria-hidden="true" />
          </span>
          <h3 className="text-xl font-semibold">{it.play.errorTitle}</h3>
          <p className="max-w-[55ch] break-words text-ink-muted" role="alert">{message}</p>
          <div className="mt-2 flex flex-wrap justify-center gap-2">
            <Button variant="primary" onClick={() => setRetryTick((t) => t + 1)}>{it.common.retry}</Button>
            <Button onClick={onClose}>{it.common.close}</Button>
          </div>
        </div>
      )}
    </Modal>
  )
}