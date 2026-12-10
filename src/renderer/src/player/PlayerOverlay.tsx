import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  FastForward,
  ListVideo,
  Loader2,
  Maximize,
  Minimize,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Sparkles,
  Subtitles,
  Volume1,
  Volume2,
  VolumeX
} from 'lucide-react'
import {
  DEFAULT_SETTINGS,
  type Episode,
  type MetaDetail,
  type PlayerCommand,
  type PlayerState,
  type PlayRequest,
  type Progress,
  type Settings,
  type SkipSegments,
  type SubStyle,
  type SubtitleCandidate,
  type Watched
} from '@shared/types'
import { AudioSubPanel } from './components/AudioSubPanel'
import { EpisodesDrawer } from './components/EpisodesDrawer'
import { ErrorOverlay } from './components/ErrorOverlay'
import { NextEpisodeCard } from './components/NextEpisodeCard'
import { SeekBar } from './components/SeekBar'
import {
  detectChapterSegments,
  findNextEpisode,
  formatEpisodeSubtitle,
  formatRemainingTime,
  formatTime,
  getActiveSkipSegment,
  getAutoplayStep,
  getNextSubTrackId,
  getRetryStartAt,
  isInNextEpisodeWindow,
  mergeSkipSegments,
  pickStreamForBinge,
  shouldAutoFetchExternalSub
} from './playerLogic'
import { playerStrings } from './strings'

const INITIAL_STATE: PlayerState = {
  status: 'loading',
  positionSec: 0,
  durationSec: 0,
  paused: false,
  volume: 100,
  muted: false,
  audioTracks: [],
  subTracks: [],
  selectedAid: null,
  selectedSid: null,
  subDelay: 0,
  hdrActive: false,
  bufferingPct: 0,
  chapters: [],
  bufferedSec: 0,
  fullscreen: false,
  hdrEnabled: true,
  fileLoaded: false,
  sessionSeq: 0
}

const AUTO_HIDE_DELAY_MS = 3000
const NEXT_EPISODE_COUNTDOWN_SEC = 10
// Slow double-clicks (elderly users) must not pause before toggling fullscreen.
const SURFACE_CLICK_DELAY_MS = 350
const SUB_STYLE_LIVE_INTERVAL_MS = 100
const SETTINGS_SAVE_DEBOUNCE_MS = 400

type OpenPanel = 'tracks' | 'episodes' | null

export function PlayerOverlay(): JSX.Element {
  const [session, setSession] = useState<PlayRequest | null>(null)
  const [state, setState] = useState<PlayerState>(INITIAL_STATE)
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS)
  const [controlsVisible, setControlsVisible] = useState(true)
  const [openPanel, setOpenPanel] = useState<OpenPanel>(null)

  // Series metadata, watched & progress for episodes drawer and next-episode
  const [meta, setMeta] = useState<MetaDetail | null>(null)
  const [loadingMeta, setLoadingMeta] = useState(false)
  const [watchedList, setWatchedList] = useState<Watched[]>([])
  const [progressList, setProgressList] = useState<Progress[]>([])
  const [resolvingEpisodeId, setResolvingEpisodeId] = useState<string | null>(null)
  const [episodeResolveError, setEpisodeResolveError] = useState<string | null>(null)

  // Subtitles search
  const [externalSubs, setExternalSubs] = useState<SubtitleCandidate[]>([])
  const [searchingSubs, setSearchingSubs] = useState(false)
  const [subsSearchDone, setSubsSearchDone] = useState(false)

  // Skip segments & next-episode countdown
  const [remoteSegments, setRemoteSegments] = useState<SkipSegments | null>(null)
  const [dismissedNextForSeq, setDismissedNextForSeq] = useState<number | null>(null)
  const [countdownSec, setCountdownSec] = useState<number | null>(null)
  // Session for which automatic next-episode resolution failed: autoplay stays stopped.
  const [autoplayFailedForSeq, setAutoplayFailedForSeq] = useState<number | null>(null)

  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const clickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastSessionSeqRef = useRef<number>(0)
  const autoSubCheckedSeqRef = useRef<number>(-1)
  const skipFetchedKeyRef = useRef<string>('')
  const countdownRunningRef = useRef(false)
  const windowDragRef = useRef<{ kind: 'move' | 'resize'; x: number; y: number } | null>(null)
  const latestStyleRef = useRef<SubStyle | null>(null)
  const styleLiveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const styleSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const styleLastLiveAtRef = useRef(0)

  const sendCommand = useCallback((cmd: PlayerCommand): void => {
    void window.api.playerCommand(cmd).catch(() => {})
  }, [])

  // Transparent background ONLY while on /player route
  useEffect(() => {
    const html = document.documentElement
    const body = document.body
    const prevHtmlBg = html.style.backgroundColor
    const prevBodyBg = body.style.backgroundColor
    const prevBodyOverflow = body.style.overflow

    html.style.backgroundColor = 'transparent'
    body.style.backgroundColor = 'transparent'
    body.style.overflow = 'hidden'

    return () => {
      html.style.backgroundColor = prevHtmlBg
      body.style.backgroundColor = prevBodyBg
      body.style.overflow = prevBodyOverflow
    }
  }, [])

  // Load initial session, settings, and subscribe to player:state
  useEffect(() => {
    let active = true
    void window.api
      .playerGetSession()
      .then((req) => {
        if (active) setSession(req)
      })
      .catch(() => {})

    void window.api
      .settingsGet()
      .then((s) => {
        if (active) setSettings(s)
      })
      .catch(() => {})

    const unsubState = window.api.on('player:state', (nextState) => {
      if (!active) return
      setState(nextState)
      const seq = nextState.sessionSeq ?? 0
      if (seq > 0 && seq !== lastSessionSeqRef.current) {
        lastSessionSeqRef.current = seq
        setExternalSubs([])
        setSubsSearchDone(false)
        setRemoteSegments(null)
        setEpisodeResolveError(null)
        setCountdownSec(null)
        countdownRunningRef.current = false
        void window.api
          .playerGetSession()
          .then((req) => {
            if (active) setSession(req)
          })
          .catch(() => {})
      }
    })

    return () => {
      active = false
      unsubState()
    }
  }, [])

  // Fetch series metadata + watched + progress when playing a series
  const sessionMetaId = session?.metaId
  const sessionType = session?.type
  const sessionVideoId = session?.videoId

  useEffect(() => {
    if (!sessionMetaId || sessionType !== 'series') {
      setMeta(null)
      setWatchedList([])
      setProgressList([])
      return
    }
    let active = true
    setLoadingMeta(true)

    void Promise.allSettled([
      window.api.metaGet('series', sessionMetaId),
      window.api.libraryGetWatchedForMeta(sessionMetaId),
      window.api.libraryGetProgressForMeta(sessionMetaId)
    ]).then(([metaRes, watchedRes, progressRes]) => {
      if (!active) return
      if (metaRes.status === 'fulfilled') setMeta(metaRes.value)
      if (watchedRes.status === 'fulfilled') setWatchedList(watchedRes.value)
      if (progressRes.status === 'fulfilled') setProgressList(progressRes.value)
      setLoadingMeta(false)
    })

    return () => {
      active = false
    }
  }, [sessionMetaId, sessionType, sessionVideoId])

  // Fetch remote skip-intro segments once file is loaded and duration is known
  useEffect(() => {
    if (!session || !state.fileLoaded || state.durationSec <= 0) return
    const key = `${session.videoId}:${Math.round(state.durationSec)}`
    if (skipFetchedKeyRef.current === key) return
    skipFetchedKeyRef.current = key

    const imdbId = session.metaId.startsWith('tt') ? session.metaId : undefined
    if (!imdbId) return

    let active = true
    void window.api
      .skipIntroGet({
        imdbId,
        season: session.episode?.season,
        episode: session.episode?.episode,
        durationSec: Math.round(state.durationSec)
      })
      .then((segs) => {
        if (active) setRemoteSegments(segs)
      })
      .catch(() => {})

    return () => {
      active = false
    }
  }, [session, state.fileLoaded, state.durationSec])

  // Search subtitles helper
  const searchExternalSubtitles = useCallback(
    async (autoAddBest: boolean): Promise<void> => {
      if (!session) return
      setSearchingSubs(true)
      try {
        const results = await window.api.subtitlesFind({
          type: session.type,
          videoId: session.videoId,
          streamUrl: session.stream.url,
          videoHash: session.stream.videoHash,
          videoSize: session.stream.videoSize ?? session.stream.sizeBytes,
          filename: session.stream.filename
        })
        setExternalSubs(results)
        setSubsSearchDone(true)
        if (autoAddBest && results.length > 0) {
          const best = results[0]
          sendCommand({
            type: 'addExternalSub',
            url: best.url,
            title: best.addonName || best.label,
            lang: best.lang
          })
        }
      } catch {
        setSubsSearchDone(true)
      } finally {
        setSearchingSubs(false)
      }
    },
    [session, sendCommand]
  )

  // Auto-fetch external subtitle after file-loaded when subsMode requires it
  useEffect(() => {
    const seq = state.sessionSeq ?? 0
    if (!session || !state.fileLoaded || autoSubCheckedSeqRef.current === seq) return
    const timer = setTimeout(() => {
      if (autoSubCheckedSeqRef.current === seq) return
      autoSubCheckedSeqRef.current = seq
      if (
        shouldAutoFetchExternalSub(
          settings,
          state.audioTracks,
          state.selectedAid,
          state.subTracks
        )
      ) {
        void searchExternalSubtitles(true)
      }
    }, 600)
    return () => clearTimeout(timer)
  }, [
    session,
    settings,
    state.fileLoaded,
    state.sessionSeq,
    state.audioTracks,
    state.selectedAid,
    state.subTracks,
    searchExternalSubtitles
  ])

  // Auto-hide controls after 3s of no mouse movement
  const forceShowControls =
    state.paused ||
    openPanel !== null ||
    state.status === 'loading' ||
    state.status === 'buffering' ||
    state.status === 'error' ||
    state.status === 'ended'

  const bumpActivity = useCallback(() => {
    setControlsVisible(true)
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current)
    hideTimerRef.current = setTimeout(() => {
      setControlsVisible(false)
    }, AUTO_HIDE_DELAY_MS)
  }, [])

  useEffect(() => {
    if (forceShowControls) {
      setControlsVisible(true)
      if (hideTimerRef.current) {
        clearTimeout(hideTimerRef.current)
        hideTimerRef.current = null
      }
      return
    }
    bumpActivity()
    return () => {
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current)
    }
  }, [forceShowControls, bumpActivity])

  // Skip segments merged (remote + chapter detection fallback)
  const mergedSegments = useMemo(() => {
    const chapterBased = detectChapterSegments(state.chapters, state.durationSec)
    return mergeSkipSegments(remoteSegments, chapterBased)
  }, [remoteSegments, state.chapters, state.durationSec])

  const activeSkip = useMemo(
    () => getActiveSkipSegment(mergedSegments, state.positionSec),
    [mergedSegments, state.positionSec]
  )

  const nextEpisode = useMemo(() => {
    if (session?.type !== 'series') return null
    return findNextEpisode(meta?.videos, session.episode)
  }, [meta?.videos, session?.episode, session?.type])

  const playEpisode = useCallback(
    async (episode: Episode): Promise<void> => {
      if (!session) return
      setResolvingEpisodeId(episode.id)
      setEpisodeResolveError(null)
      // Any resolution failure stops the automatic countdown for this session and shows the
      // Italian error card; the user decides whether to retry (no endless stream searches).
      const failResolution = (): void => {
        setEpisodeResolveError(playerStrings.streamNotFound)
        setCountdownSec(null)
        countdownRunningRef.current = false
        setAutoplayFailedForSeq(lastSessionSeqRef.current)
      }
      try {
        const streams = await window.api.streamsFind('series', episode.id)
        const chosen = pickStreamForBinge(streams, session.stream.bingeGroup)
        if (!chosen) {
          failResolution()
          return
        }
        const nextReq: PlayRequest = {
          metaId: session.metaId,
          type: 'series',
          videoId: episode.id,
          title: session.title,
          episode,
          stream: chosen
        }
        setOpenPanel(null)
        setCountdownSec(null)
        countdownRunningRef.current = false
        await window.api.playerOpen(nextReq)
      } catch {
        failResolution()
      } finally {
        setResolvingEpisodeId(null)
      }
    },
    [session]
  )

  const showNextEpisodeCard =
    nextEpisode !== null &&
    dismissedNextForSeq !== (state.sessionSeq ?? 0) &&
    state.status !== 'error' &&
    (state.status === 'ended' ||
      isInNextEpisodeWindow(mergedSegments, state.positionSec, state.durationSec))

  // Next episode 10-second autoplay countdown
  const autoplayBlocked = autoplayFailedForSeq === (state.sessionSeq ?? 0)

  useEffect(() => {
    if (!showNextEpisodeCard || !nextEpisode || !settings.player.autoplayNext || autoplayBlocked) {
      setCountdownSec(null)
      countdownRunningRef.current = false
      return
    }
    if (!countdownRunningRef.current) {
      countdownRunningRef.current = true
      setCountdownSec(NEXT_EPISODE_COUNTDOWN_SEC)
    }
  }, [showNextEpisodeCard, nextEpisode, settings.player.autoplayNext, autoplayBlocked])

  useEffect(() => {
    const step = getAutoplayStep({
      countdownSec,
      hasNext: nextEpisode !== null,
      resolving: resolvingEpisodeId !== null,
      hasError: autoplayBlocked,
      paused: state.paused,
      status: state.status
    })
    if (step === 'idle' || step === 'wait' || !nextEpisode) return
    if (step === 'play') {
      void playEpisode(nextEpisode)
      return
    }
    const timer = setTimeout(() => {
      setCountdownSec((prev) => (prev !== null ? prev - 1 : null))
    }, 1000)
    return () => clearTimeout(timer)
  }, [
    autoplayBlocked,
    countdownSec,
    nextEpisode,
    playEpisode,
    resolvingEpisodeId,
    state.paused,
    state.status
  ])

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        if (e.key !== 'Escape') return
      }
      bumpActivity()

      switch (e.key) {
        case ' ':
        case 'k':
        case 'K':
          e.preventDefault()
          sendCommand({ type: 'togglePause' })
          break
        case 'ArrowLeft':
          e.preventDefault()
          sendCommand({ type: 'seekRelative', deltaSec: -10 })
          break
        case 'ArrowRight':
          e.preventDefault()
          sendCommand({ type: 'seekRelative', deltaSec: 10 })
          break
        case 'ArrowUp':
          e.preventDefault()
          sendCommand({ type: 'setVolume', volume: Math.min(130, state.volume + 5) })
          break
        case 'ArrowDown':
          e.preventDefault()
          sendCommand({ type: 'setVolume', volume: Math.max(0, state.volume - 5) })
          break
        case 'f':
        case 'F':
          e.preventDefault()
          sendCommand({ type: 'toggleFullscreen' })
          break
        case 'm':
        case 'M':
          e.preventDefault()
          sendCommand({ type: 'setMuted', muted: !state.muted })
          break
        case 's':
        case 'S': {
          e.preventDefault()
          const nextSid = getNextSubTrackId(state.subTracks, state.selectedSid)
          sendCommand({ type: 'setSubTrack', sid: nextSid })
          break
        }
        case 'Escape':
          e.preventDefault()
          if (openPanel !== null) {
            setOpenPanel(null)
          } else if (state.fullscreen) {
            sendCommand({ type: 'setFullscreen', enabled: false })
          }
          // Esc never leaves the player by accident: use the "Indietro" button.
          break
        default:
          break
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    bumpActivity,
    openPanel,
    sendCommand,
    state.fullscreen,
    state.muted,
    state.selectedSid,
    state.subTracks,
    state.volume
  ])

  const handleSurfaceClick = (): void => {
    bumpActivity()
    if (openPanel !== null) {
      setOpenPanel(null)
      return
    }
    if (clickTimerRef.current) clearTimeout(clickTimerRef.current)
    clickTimerRef.current = setTimeout(() => {
      clickTimerRef.current = null
      sendCommand({ type: 'togglePause' })
    }, SURFACE_CLICK_DELAY_MS)
  }

  const handleSurfaceDoubleClick = (): void => {
    if (clickTimerRef.current) {
      clearTimeout(clickTimerRef.current)
      clickTimerRef.current = null
    }
    sendCommand({ type: 'toggleFullscreen' })
  }

  // Live preview to mpv at most every ~100 ms; disk write debounced to ~400 ms.
  const sendLiveStyle = useCallback((): void => {
    if (styleLiveTimerRef.current) {
      clearTimeout(styleLiveTimerRef.current)
      styleLiveTimerRef.current = null
    }
    if (!latestStyleRef.current) return
    styleLastLiveAtRef.current = Date.now()
    sendCommand({ type: 'setSubStyle', style: latestStyleRef.current })
  }, [sendCommand])

  const flushStyleSave = useCallback((): void => {
    if (styleSaveTimerRef.current) {
      clearTimeout(styleSaveTimerRef.current)
      styleSaveTimerRef.current = null
      if (latestStyleRef.current) {
        void window.api.settingsUpdate({ subStyle: latestStyleRef.current }).catch(() => {})
      }
    }
    if (styleLiveTimerRef.current) sendLiveStyle()
  }, [sendLiveStyle])

  useEffect(() => flushStyleSave, [flushStyleSave])

  const handleSubStyleChange = (patch: Partial<SubStyle>): void => {
    const nextSubStyle: SubStyle = { ...(latestStyleRef.current ?? settings.subStyle), ...patch }
    latestStyleRef.current = nextSubStyle
    setSettings((prev) => ({ ...prev, subStyle: nextSubStyle }))

    const sinceLive = Date.now() - styleLastLiveAtRef.current
    if (sinceLive >= SUB_STYLE_LIVE_INTERVAL_MS) {
      sendLiveStyle()
    } else if (!styleLiveTimerRef.current) {
      styleLiveTimerRef.current = setTimeout(sendLiveStyle, SUB_STYLE_LIVE_INTERVAL_MS - sinceLive)
    }

    if (styleSaveTimerRef.current) clearTimeout(styleSaveTimerRef.current)
    styleSaveTimerRef.current = setTimeout(() => {
      styleSaveTimerRef.current = null
      if (latestStyleRef.current) {
        void window.api.settingsUpdate({ subStyle: latestStyleRef.current }).catch(() => {})
      }
    }, SETTINGS_SAVE_DEBOUNCE_MS)
  }

  // Frameless transparent player window: drag/resize driven from the overlay.
  const startWindowDrag = (kind: 'move' | 'resize', e: React.PointerEvent<HTMLElement>): void => {
    if (state.fullscreen) return
    e.preventDefault()
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    windowDragRef.current = { kind, x: e.screenX, y: e.screenY }
  }

  const moveWindowDrag = (e: React.PointerEvent<HTMLElement>): void => {
    const drag = windowDragRef.current
    if (!drag) return
    const dx = e.screenX - drag.x
    const dy = e.screenY - drag.y
    if (dx === 0 && dy === 0) return
    windowDragRef.current = { ...drag, x: e.screenX, y: e.screenY }
    sendCommand(
      drag.kind === 'move'
        ? { type: 'moveWindowBy', dx, dy }
        : { type: 'resizeWindowBy', dw: dx, dh: dy }
    )
  }

  const endWindowDrag = (e: React.PointerEvent<HTMLElement>): void => {
    if (!windowDragRef.current) return
    windowDragRef.current = null
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
  }

  const handleVolumeWheel = (e: React.WheelEvent<HTMLDivElement>): void => {
    // React wheel listeners are passive: preventDefault() is not allowed (and not needed here).
    e.stopPropagation()
    const delta = e.deltaY < 0 ? 5 : -5
    sendCommand({ type: 'setVolume', volume: Math.max(0, Math.min(130, state.volume + delta)) })
  }

  const hdrEnabled = state.hdrEnabled ?? settings.player.hdr
  const showUi = forceShowControls || controlsVisible
  const episodeSubtitle = formatEpisodeSubtitle(session?.episode)

  const VolumeIcon =
    state.muted || state.volume === 0 ? VolumeX : state.volume < 55 ? Volume1 : Volume2

  return (
    <div
      onMouseMove={bumpActivity}
      onClick={handleSurfaceClick}
      onDoubleClick={handleSurfaceDoubleClick}
      className={`relative h-screen w-screen overflow-hidden bg-transparent text-white select-none ${
        showUi ? 'cursor-default' : 'cursor-none'
      }`}
    >
      {/* Top gradient bar */}
      <div
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => {
          // Drag the window from the empty part of the top bar (buttons keep their click).
          if ((e.target as HTMLElement).closest('button')) return
          startWindowDrag('move', e)
        }}
        onPointerMove={moveWindowDrag}
        onPointerUp={endWindowDrag}
        onPointerCancel={endWindowDrag}
        className={`absolute inset-x-0 top-0 z-20 flex items-center justify-between bg-gradient-to-b from-black/85 via-black/45 to-transparent px-8 pt-6 pb-16 transition-opacity duration-200 ${
          showUi ? 'opacity-100' : 'invisible pointer-events-none opacity-0'
        }`}
      >
        <div className="flex min-w-0 items-center gap-5">
          <button
            type="button"
            onClick={() => void window.api.playerClose()}
            className="flex items-center gap-2.5 rounded-2xl bg-black/45 px-5 py-3 text-lg font-bold text-white ring-1 ring-white/20 backdrop-blur-md transition hover:bg-white/20"
          >
            <ArrowLeft className="h-6 w-6" />
            <span>{playerStrings.back}</span>
          </button>

          <div className="min-w-0">
            <h1 className="truncate text-2xl font-bold drop-shadow">
              {session?.title ?? ''}
            </h1>
            {episodeSubtitle && (
              <p className="truncate text-base font-medium text-white/80 drop-shadow">
                {episodeSubtitle}
              </p>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-3">
          {state.hdrActive && (
            <span className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500/25 px-3.5 py-2 text-base font-bold text-amber-200 ring-1 ring-amber-400/50 backdrop-blur-md">
              <Sparkles className="h-4 w-4" />
              {playerStrings.hdrActive}
            </span>
          )}
          {session?.type === 'series' && (
            <button
              type="button"
              onClick={() => setOpenPanel((p) => (p === 'episodes' ? null : 'episodes'))}
              className={`flex items-center gap-2 rounded-2xl px-5 py-3 text-base font-bold ring-1 backdrop-blur-md transition ${
                openPanel === 'episodes'
                  ? 'bg-accent text-white ring-accent'
                  : 'bg-black/45 text-white ring-white/20 hover:bg-white/20'
              }`}
            >
              <ListVideo className="h-5 w-5" />
              <span>{playerStrings.episodes}</span>
            </button>
          )}
        </div>
      </div>

      {/* Center loading/buffering or big play/pause */}
      {state.status === 'loading' || state.status === 'buffering' ? (
        <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-4">
          <div className="flex h-24 w-24 items-center justify-center rounded-full bg-black/65 ring-1 ring-white/20 backdrop-blur-md">
            <Loader2 className="h-12 w-12 animate-spin text-accent" />
          </div>
          <div className="rounded-full bg-black/65 px-5 py-2 text-lg font-semibold text-white backdrop-blur-md">
            {state.status === 'buffering' && state.bufferingPct > 0
              ? playerStrings.bufferingWithPct(state.bufferingPct)
              : state.status === 'loading'
                ? playerStrings.loadingStream
                : playerStrings.buffering}
          </div>
        </div>
      ) : state.status !== 'error' ? (
        <div
          className={`pointer-events-none absolute inset-0 z-10 flex items-center justify-center transition-opacity duration-200 ${
            showUi && openPanel === null ? 'opacity-100' : 'invisible opacity-0'
          }`}
        >
          <button
            type="button"
            aria-label={state.paused ? playerStrings.play : playerStrings.pause}
            onClick={(e) => {
              e.stopPropagation()
              sendCommand({ type: 'togglePause' })
            }}
            className="pointer-events-auto flex h-24 w-24 items-center justify-center rounded-full bg-black/60 text-white shadow-2xl ring-2 ring-white/30 backdrop-blur-md transition hover:scale-105 hover:bg-accent/90"
          >
            {state.paused || state.status === 'ended' ? (
              <Play className="ml-1.5 h-12 w-12 fill-white" />
            ) : (
              <Pause className="h-12 w-12 fill-white" />
            )}
          </button>
        </div>
      ) : null}

      {/* Skip Intro / Recap pill button */}
      {activeSkip && openPanel === null && state.status !== 'error' && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            sendCommand({ type: 'seek', positionSec: activeSkip.segment.endSec })
          }}
          className="absolute bottom-36 right-8 z-20 flex items-center gap-2.5 rounded-2xl border border-white/30 bg-white/95 px-6 py-3.5 text-lg font-bold text-black shadow-2xl transition hover:scale-105 hover:bg-white"
        >
          <FastForward className="h-5 w-5" />
          <span>
            {activeSkip.kind === 'recap' ? playerStrings.skipRecap : playerStrings.skipIntro}
          </span>
        </button>
      )}

      {/* Next Episode card */}
      {showNextEpisodeCard && nextEpisode && openPanel === null && (
        <NextEpisodeCard
          episode={nextEpisode}
          countdownSec={countdownSec}
          loading={resolvingEpisodeId === nextEpisode.id}
          error={episodeResolveError}
          onPlayNow={() => void playEpisode(nextEpisode)}
          onCancel={() => {
            setDismissedNextForSeq(state.sessionSeq ?? 0)
            setCountdownSec(null)
            countdownRunningRef.current = false
          }}
        />
      )}

      {/* Audio & Subtitles panel */}
      {openPanel === 'tracks' && (
        <AudioSubPanel
          audioTracks={state.audioTracks}
          subTracks={state.subTracks}
          selectedAid={state.selectedAid}
          selectedSid={state.selectedSid}
          subDelay={state.subDelay}
          subStyle={settings.subStyle}
          externalSubs={externalSubs}
          searchingSubs={searchingSubs}
          searchDone={subsSearchDone}
          onSelectAudio={(aid) => sendCommand({ type: 'setAudioTrack', aid })}
          onSelectSub={(sid) => sendCommand({ type: 'setSubTrack', sid })}
          onSearchMoreSubs={() => void searchExternalSubtitles(false)}
          onAddExternalSub={(sub) =>
            sendCommand({
              type: 'addExternalSub',
              url: sub.url,
              title: sub.addonName || sub.label,
              lang: sub.lang
            })
          }
          onAdjustDelay={(deltaSec) => sendCommand({ type: 'adjustSubDelay', deltaSec })}
          onResetDelay={() => sendCommand({ type: 'setSubDelay', delaySec: 0 })}
          onChangeStyle={handleSubStyleChange}
          onClose={() => setOpenPanel(null)}
        />
      )}

      {/* Episodes side drawer */}
      {openPanel === 'episodes' && (
        <EpisodesDrawer
          episodes={meta?.videos ?? []}
          currentEpisode={session?.episode}
          watchedList={watchedList}
          progressList={progressList}
          loading={loadingMeta}
          resolvingEpisodeId={resolvingEpisodeId}
          resolveError={episodeResolveError}
          onSelectEpisode={(ep) => void playEpisode(ep)}
          onClose={() => setOpenPanel(null)}
        />
      )}

      {/* Bottom control bar */}
      <div
        onClick={(e) => e.stopPropagation()}
        className={`absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/90 via-black/60 to-transparent px-8 pt-16 pb-6 transition-opacity duration-200 ${
          showUi ? 'opacity-100' : 'invisible pointer-events-none opacity-0'
        }`}
      >
        <SeekBar
          positionSec={state.positionSec}
          durationSec={state.durationSec}
          bufferedSec={state.bufferedSec ?? 0}
          onSeek={(sec) => sendCommand({ type: 'seek', positionSec: sec })}
        />

        <div className="mt-2 flex flex-wrap items-center justify-between gap-4">
          {/* Left cluster: play/pause, ±10s, volume, time */}
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => sendCommand({ type: 'togglePause' })}
              aria-label={state.paused ? playerStrings.play : playerStrings.pause}
              className="flex h-12 w-12 items-center justify-center rounded-xl bg-white/15 text-white transition hover:bg-white/25"
            >
              {state.paused || state.status === 'ended' ? (
                <Play className="ml-0.5 h-6 w-6 fill-white" />
              ) : (
                <Pause className="h-6 w-6 fill-white" />
              )}
            </button>

            <button
              type="button"
              onClick={() => sendCommand({ type: 'seekRelative', deltaSec: -10 })}
              aria-label={playerStrings.seekBack10}
              title={playerStrings.seekBack10}
              className="flex h-12 items-center gap-1 rounded-xl bg-white/10 px-3.5 text-base font-bold transition hover:bg-white/25"
            >
              <RotateCcw className="h-5 w-5" />
              <span>10</span>
            </button>

            <button
              type="button"
              onClick={() => sendCommand({ type: 'seekRelative', deltaSec: 10 })}
              aria-label={playerStrings.seekForward10}
              title={playerStrings.seekForward10}
              className="flex h-12 items-center gap-1 rounded-xl bg-white/10 px-3.5 text-base font-bold transition hover:bg-white/25"
            >
              <span>10</span>
              <RotateCw className="h-5 w-5" />
            </button>

            {/* Volume */}
            <div
              onWheel={handleVolumeWheel}
              className="flex items-center gap-2 rounded-xl bg-white/10 px-3 py-2"
            >
              <button
                type="button"
                onClick={() => sendCommand({ type: 'setMuted', muted: !state.muted })}
                aria-label={state.muted ? playerStrings.unmute : playerStrings.mute}
                className="p-1 text-white hover:text-accent"
              >
                <VolumeIcon className="h-6 w-6" />
              </button>
              <input
                type="range"
                aria-label={playerStrings.volume}
                min={0}
                max={130}
                step={1}
                value={state.muted ? 0 : state.volume}
                onChange={(e) => {
                  const val = Number(e.target.value)
                  if (state.muted && val > 0) {
                    sendCommand({ type: 'setMuted', muted: false })
                  }
                  sendCommand({ type: 'setVolume', volume: val })
                }}
                className="h-11 w-28 cursor-pointer accent-accent"
              />
              <span className="w-14 text-right text-base font-semibold tabular-nums text-white/85">
                {state.muted ? '0%' : `${state.volume}%`}
              </span>
            </div>

            {/* Elapsed / Remaining */}
            <div className="ml-2 flex items-center gap-2 text-base font-semibold tabular-nums text-white/90">
              <span>{formatTime(state.positionSec)}</span>
              <span className="text-white/45">/</span>
              <span className="text-white/75">
                {formatRemainingTime(state.positionSec, state.durationSec)}
              </span>
            </div>
          </div>

          {/* Right cluster: Audio/Subs, HDR, Fullscreen */}
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setOpenPanel((p) => (p === 'tracks' ? null : 'tracks'))}
              className={`flex h-12 items-center gap-2 rounded-xl px-4 text-base font-bold transition ${
                openPanel === 'tracks'
                  ? 'bg-accent text-white'
                  : 'bg-white/15 text-white hover:bg-white/25'
              }`}
            >
              <Subtitles className="h-5 w-5" />
              <span>{playerStrings.audioAndSubs}</span>
            </button>

            <button
              type="button"
              onClick={() => sendCommand({ type: 'setHdr', enabled: !hdrEnabled })}
              aria-pressed={hdrEnabled}
              title={hdrEnabled ? playerStrings.hdrDisable : playerStrings.hdrEnable}
              className={`flex h-12 items-center gap-2 rounded-xl px-4 text-base font-bold transition ${
                state.hdrActive
                  ? 'bg-amber-500/30 text-amber-200 ring-1 ring-amber-400/60 hover:bg-amber-500/40'
                  : hdrEnabled
                    ? 'bg-white/20 text-white hover:bg-white/30'
                    : 'bg-white/10 text-white/55 hover:bg-white/20 hover:text-white'
              }`}
            >
              <Sparkles className="h-5 w-5" />
              <span>
                {state.hdrActive
                  ? playerStrings.hdrActive
                  : hdrEnabled
                    ? playerStrings.hdrOn
                    : playerStrings.hdrOff}
              </span>
            </button>

            <button
              type="button"
              onClick={() => sendCommand({ type: 'toggleFullscreen' })}
              aria-label={
                state.fullscreen ? playerStrings.fullscreenExit : playerStrings.fullscreenEnter
              }
              title={
                state.fullscreen ? playerStrings.fullscreenExit : playerStrings.fullscreenEnter
              }
              className="flex h-12 w-12 items-center justify-center rounded-xl bg-white/15 text-white transition hover:bg-white/25"
            >
              {state.fullscreen ? (
                <Minimize className="h-6 w-6" />
              ) : (
                <Maximize className="h-6 w-6" />
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Resize grip (bottom-right corner, hidden in fullscreen) */}
      {!state.fullscreen && (
        <div
          role="separator"
          aria-label={playerStrings.resizeWindow}
          onPointerDown={(e) => startWindowDrag('resize', e)}
          onPointerMove={moveWindowDrag}
          onPointerUp={endWindowDrag}
          onPointerCancel={endWindowDrag}
          onClick={(e) => e.stopPropagation()}
          className={`absolute bottom-0 right-0 z-30 h-8 w-8 cursor-nwse-resize touch-none transition-opacity duration-200 ${
            showUi ? 'opacity-100' : 'invisible opacity-0'
          }`}
        >
          <svg viewBox="0 0 32 32" className="h-full w-full text-white/60" aria-hidden="true">
            <path d="M28 12 12 28M28 20 20 28M28 4 4 28" stroke="currentColor" strokeWidth="2" fill="none" />
          </svg>
        </div>
      )}

      {/* Error card */}
      {state.status === 'error' && (
        <ErrorOverlay
          message={state.error}
          onRetry={() => {
            if (session) {
              // Resume from where playback broke instead of restarting from the beginning.
              void window.api.playerOpen({
                ...session,
                startAtSec: getRetryStartAt(state.positionSec, session.startAtSec)
              })
            }
          }}
          onChooseAnother={() => void window.api.playerClose()}
        />
      )}
    </div>
  )
}
