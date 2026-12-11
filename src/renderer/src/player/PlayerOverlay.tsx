import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  FastForward,
  Loader2,
  Maximize,
  Minimize,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Settings2,
  SlidersHorizontal,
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
import { NextEpisodeCard, PlaybackRating } from './components/NextEpisodeCard'
import { Toaster } from '../components/ui/Toaster'
import { ratingPromptVisible, stepRatingAutoplay } from '../lib/ratings'
import { SeekBar } from './components/SeekBar'
import { ControlTip } from './components/ControlTip'
import './components/playerChrome.css'
import {
  detectChapterSegments,
  executeSubtitleSearch,
  findNextEpisode,
  formatEpisodeSubtitle,
  formatRemainingTime,
  formatTime,
  getActiveSkipSegment,
  getNextSubTrackId,
  getRetryStartAt,
  hasReachedRecognisedCredits,
  isInNextEpisodeWindow,
  mergeSkipSegments,
  resolveAndOpenEpisode,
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
  const [trackPage, setTrackPage] = useState<'audio' | 'subs' | 'style'>('audio')
  const [volumeOpen, setVolumeOpen] = useState(false)
  const overlayRef = useRef<HTMLDivElement>(null)
  const panelTriggerRef = useRef<HTMLButtonElement | null>(null)

  const closePanel = useCallback((): void => {
    setOpenPanel(null)
    panelTriggerRef.current?.focus()
  }, [])

  const togglePanel = (
    trigger: HTMLButtonElement,
    panel: Exclude<OpenPanel, null>,
    page: typeof trackPage = 'audio'
  ): void => {
    if (openPanel === panel && (panel === 'episodes' || trackPage === page)) {
      closePanel()
      return
    }
    panelTriggerRef.current = trigger
    setTrackPage(page)
    setOpenPanel(panel)
  }

  const playbackError = state.status === 'error'
  useEffect(() => {
    if (playbackError) {
      overlayRef.current?.querySelector<HTMLElement>('#player-error button')?.focus()
    } else if (openPanel) {
      overlayRef.current?.querySelector<HTMLElement>('.player-drawer-header button')?.focus()
    }
  }, [openPanel, playbackError])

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
  const [ratingActive, setRatingActive] = useState(false)
  const [countdownSec, setCountdownSec] = useState<number | null>(null)
  // Session for which automatic next-episode resolution failed: autoplay stays stopped.
  const [autoplayFailedForSeq, setAutoplayFailedForSeq] = useState<number | null>(null)

  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const clickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastSessionSeqRef = useRef<number>(0)
  const autoSubCheckedSeqRef = useRef<number>(-1)
  const subSearchTokenRef = useRef(0)
  const playEpisodeGenRef = useRef(0)
  const creditsWatchedSeqRef = useRef(-1)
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
        subSearchTokenRef.current += 1
        playEpisodeGenRef.current += 1
        setResolvingEpisodeId(null)
        setSearchingSubs(false)
        setExternalSubs([])
        setSubsSearchDone(false)
        setRemoteSegments(null)
        skipFetchedKeyRef.current = ''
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

  const sessionSeason = session?.episode?.season
  const sessionEpisode = session?.episode?.episode
  const sessionSeq = state.sessionSeq ?? 0
  const roundedDurationSec = Math.round(state.durationSec)

  // Fetch remote skip-intro segments once file is loaded and duration is known
  useEffect(() => {
    if (!sessionMetaId || !sessionVideoId || !state.fileLoaded || roundedDurationSec <= 0) return
    const key = `${sessionSeq}:${sessionVideoId}:${roundedDurationSec}`
    if (skipFetchedKeyRef.current === key) return
    skipFetchedKeyRef.current = key

    const imdbId = sessionMetaId.startsWith('tt') ? sessionMetaId : undefined
    if (!imdbId) return

    let active = true
    void window.api
      .skipIntroGet({
        imdbId,
        season: sessionSeason,
        episode: sessionEpisode,
        durationSec: roundedDurationSec
      })
      .then((segs) => {
        if (active) setRemoteSegments(segs)
      })
      .catch(() => {})

    return () => {
      active = false
    }
  }, [sessionSeq, sessionMetaId, sessionVideoId, sessionSeason, sessionEpisode, state.fileLoaded, roundedDurationSec])

  // Search subtitles helper
  const searchExternalSubtitles = useCallback(
    async (autoAddBest: boolean, expectedSeq = lastSessionSeqRef.current): Promise<void> => {
      if (!session) return
      const token = ++subSearchTokenRef.current
      await executeSubtitleSearch({
        find: () =>
          window.api.subtitlesFind({
            type: session.type,
            videoId: session.videoId,
            streamUrl: session.stream.url,
            videoHash: session.stream.videoHash,
            videoSize: session.stream.videoSize ?? session.stream.sizeBytes,
            filename: session.stream.filename
          }),
        autoAddBest,
        isCurrent: () => lastSessionSeqRef.current === expectedSeq && subSearchTokenRef.current === token,
        onStart: () => setSearchingSubs(true),
        onResults: (results, best) => {
          setExternalSubs(results)
          setSubsSearchDone(true)
          if (best) {
            sendCommand({
              type: 'addExternalSub',
              url: best.url,
              title: best.addonName || best.label,
              lang: best.lang
            })
          }
        },
        onError: () => setSubsSearchDone(true),
        onFinish: () => setSearchingSubs(false)
      })
    },
    [session, sendCommand]
  )

  // Auto-fetch external subtitle after file-loaded when subsMode requires it
  useEffect(() => {
    const seq = state.sessionSeq ?? 0
    if (!session || !state.fileLoaded || autoSubCheckedSeqRef.current === seq) return
    const timer = setTimeout(() => {
      if (autoSubCheckedSeqRef.current === seq || lastSessionSeqRef.current !== seq) return
      autoSubCheckedSeqRef.current = seq
      if (
        shouldAutoFetchExternalSub(
          settings,
          state.audioTracks,
          state.selectedAid,
          state.subTracks
        )
      ) {
        void searchExternalSubtitles(true, seq)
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
      if (
        !windowDragRef.current &&
        !overlayRef.current?.querySelector(
          '[data-chrome]:hover, [data-chrome] :focus-visible, [data-dragging="true"]'
        )
      ) setControlsVisible(false)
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

  const markWatchedIfCreditsReached = useCallback((): void => {
    const seq = lastSessionSeqRef.current
    if (!session || seq <= 0 || creditsWatchedSeqRef.current === seq) return
    if (!state.fileLoaded || state.durationSec <= 0) return
    if (!hasReachedRecognisedCredits(mergedSegments, state.positionSec)) return
    creditsWatchedSeqRef.current = seq
    void window.api.libraryMarkWatched(session.metaId, session.videoId).catch(() => {})
  }, [session, state.fileLoaded, state.durationSec, mergedSegments, state.positionSec])

  useEffect(() => {
    markWatchedIfCreditsReached()
  }, [markWatchedIfCreditsReached])

  const playEpisode = useCallback(
    async (episode: Episode): Promise<void> => {
      if (!session) return
      const gen = ++playEpisodeGenRef.current
      const seq = lastSessionSeqRef.current
      // Any resolution failure stops the automatic countdown for this session and shows the
      // Italian error card; the user decides whether to retry (no endless stream searches).
      const failResolution = (): void => {
        setEpisodeResolveError(playerStrings.streamNotFound)
        setCountdownSec(null)
        countdownRunningRef.current = false
        setAutoplayFailedForSeq(seq)
      }
      await resolveAndOpenEpisode({
        findStreams: () => window.api.streamsFind('series', episode.id),
        bingeGroup: session.stream.bingeGroup,
        isCurrent: () => playEpisodeGenRef.current === gen && lastSessionSeqRef.current === seq,
        onStart: () => {
          setResolvingEpisodeId(episode.id)
          setEpisodeResolveError(null)
        },
        onOpen: async (chosen) => {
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
          markWatchedIfCreditsReached()
          await window.api.playerOpen(nextReq)
        },
        onFail: failResolution,
        onFinish: () => setResolvingEpisodeId(null)
      })
    },
    [session, markWatchedIfCreditsReached]
  )

  const showNextEpisodeCard =
    nextEpisode !== null &&
    dismissedNextForSeq !== (state.sessionSeq ?? 0) &&
    state.status !== 'error' &&
    (state.status === 'ended' ||
      isInNextEpisodeWindow(mergedSegments, state.positionSec, state.durationSec))

  const showRating = session !== null && ratingPromptVisible(
    state.status, showNextEpisodeCard, dismissedNextForSeq === (state.sessionSeq ?? 0)
  )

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
    const step = stepRatingAutoplay({
      countdownSec,
      hasNext: nextEpisode !== null,
      resolving: resolvingEpisodeId !== null,
      hasError: autoplayBlocked,
      paused: state.paused,
      status: state.status
    }, ratingActive)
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
    ratingActive,
    resolvingEpisodeId,
    state.paused,
    state.status
  ])

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      const target = e.target as HTMLElement | null
      bumpActivity()
      if (e.key === 'Tab' && (playbackError || openPanel)) {
        const panel = overlayRef.current?.querySelector(playbackError ? '#player-error' : '.player-drawer')
        const items = panel?.querySelectorAll<HTMLElement>(
          'button:not(:disabled):not([tabindex="-1"]), select, input:not(:disabled)'
        )
        if (items?.length) {
          const first = items[0]
          const last = items[items.length - 1]
          if (!panel?.contains(target) || (e.shiftKey ? target === first : target === last)) {
            e.preventDefault()
            const next = e.shiftKey ? last : first
            next.focus()
          }
        }
        return
      }
      if (e.key !== 'Escape') {
        if (target?.closest('input, textarea, select, [role="radiogroup"]')) return
        if (e.key === ' ' && target?.closest('button, [role="slider"]')) return
      }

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
            closePanel()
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
    closePanel,
    openPanel,
    playbackError,
    sendCommand,
    state.fullscreen,
    state.muted,
    state.selectedSid,
    state.subTracks,
    state.volume
  ])

  const handleSurfaceClick = (): void => {
    bumpActivity()
    setVolumeOpen(false)
    if (openPanel !== null) {
      closePanel()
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

  const showUi = forceShowControls || controlsVisible
  const episodeSubtitle = formatEpisodeSubtitle(session?.episode)

  const VolumeIcon =
    state.muted || state.volume === 0 ? VolumeX : state.volume < 55 ? Volume1 : Volume2

  const playLabel = state.status === 'ended' ? playerStrings.replay : state.paused ? playerStrings.play : playerStrings.pause
  const muteLabel = state.muted ? playerStrings.unmute : playerStrings.mute
  const fullscreenLabel = state.fullscreen ? playerStrings.fullscreenExit : playerStrings.fullscreenEnter

  return (
    <div
      ref={overlayRef}
      data-text-size={settings.ui.textSize}
      onMouseMove={bumpActivity}
      onFocus={bumpActivity}
      onBlur={bumpActivity}
      onPointerUp={bumpActivity}
      onClick={handleSurfaceClick}
      onDoubleClick={handleSurfaceDoubleClick}
      className={`player-overlay relative h-[100dvh] w-full overflow-hidden select-none ${showUi ? 'cursor-default' : 'cursor-none'}`}
    >
      <div aria-hidden="true" data-hidden={!showUi} className="player-fade player-scrim player-scrim-top" />
      <div aria-hidden="true" data-hidden={!showUi} className="player-fade player-scrim player-scrim-bottom" />
      {!playbackError && (
        <div
          data-chrome
          data-hidden={!showUi}
          onMouseLeave={bumpActivity}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => {
            // Drag the window from the empty part of the top bar (buttons keep their click).
            if ((e.target as HTMLElement).closest('button')) return
            startWindowDrag('move', e)
          }}
          onPointerMove={moveWindowDrag}
          onPointerUp={endWindowDrag}
          onPointerCancel={endWindowDrag}
          className="player-top player-fade"
        >
          <button type="button" className="player-button shrink-0" onClick={() => void window.api.playerClose()}>
            <ArrowLeft aria-hidden="true" />
            {playerStrings.back}
          </button>
          <div className="min-w-0">
            <h1 className="truncate" title={session?.title}>{session?.title}</h1>
            {episodeSubtitle && <p className="truncate" title={episodeSubtitle}>{episodeSubtitle}</p>}
          </div>
        </div>
      )}

      {(state.status === 'loading' || state.status === 'buffering') && (
        <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center">
          <div className="flex items-center gap-[12px] rounded-lg border border-[var(--border-strong)] bg-panel px-[14px] py-[8px]">
            <Loader2 className="size-[28px] motion-safe:animate-spin text-brand" aria-hidden="true" />
            <span role="status">{state.status === 'loading' ? playerStrings.loadingStream : playerStrings.buffering}</span>
            {state.status === 'buffering' && state.bufferingPct > 0 && (
              <span className="tabular-nums">{state.bufferingPct}%</span>
            )}
          </div>
        </div>
      )}

      {openPanel === null && !playbackError && (activeSkip || showNextEpisodeCard || showRating) && (
        <div className="player-context" data-chrome onMouseLeave={bumpActivity} onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
          {activeSkip && (
            <button type="button" className="player-button bg-[var(--hero-cta)] !text-[var(--hero-cta-ink)] hover:!bg-white/90" onClick={() => sendCommand({ type: 'seek', positionSec: activeSkip.segment.endSec })}>
              <FastForward aria-hidden="true" />
              {activeSkip.kind === 'recap' ? playerStrings.skipRecap : playerStrings.skipIntro}
            </button>
          )}
          {(showNextEpisodeCard || showRating) && (
            <NextEpisodeCard
              episode={showNextEpisodeCard ? nextEpisode : null}
              rating={showRating && session ? (
                <PlaybackRating key={`${state.sessionSeq}:${session.videoId}`} session={session} onActiveChange={setRatingActive} />
              ) : null}
              ratingActive={ratingActive}
              countdownSec={countdownSec}
              loading={resolvingEpisodeId !== null}
              error={episodeResolveError}
              onPlayNow={() => { if (nextEpisode) void playEpisode(nextEpisode) }}
              onCancel={() => {
                playEpisodeGenRef.current += 1
                setResolvingEpisodeId(null)
                setDismissedNextForSeq(state.sessionSeq ?? 0)
                setCountdownSec(null)
                countdownRunningRef.current = false
              }}
            />
          )}
        </div>
      )}

      <Toaster />

      {openPanel === 'tracks' && !playbackError && (
        <AudioSubPanel
          page={trackPage}
          onPageChange={setTrackPage}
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
          onClose={closePanel}
        />
      )}

      {/* Episodes side drawer */}
      {openPanel === 'episodes' && !playbackError && (
        <EpisodesDrawer
          episodes={meta?.videos ?? []}
          currentEpisode={session?.episode}
          watchedList={watchedList}
          progressList={progressList}
          loading={loadingMeta}
          resolvingEpisodeId={resolvingEpisodeId}
          resolveError={episodeResolveError}
          onSelectEpisode={(ep) => void playEpisode(ep)}
          onClose={closePanel}
        />
      )}

      {/* Episodes side tab (Stremio-like), series only; docks to the drawer's left edge when open */}
      {session?.type === 'series' && !playbackError && (
        <div
          data-chrome
          data-hidden={!showUi && openPanel !== 'episodes'}
          data-open={openPanel === 'episodes'}
          className="player-side-tab player-tip-anchor player-fade"
          onMouseLeave={bumpActivity}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          <button type="button" aria-label={playerStrings.episodes} aria-controls="player-episodes" aria-expanded={openPanel === 'episodes'} onClick={(e) => togglePanel(e.currentTarget, 'episodes')}>
            {openPanel === 'episodes' ? <ChevronRight aria-hidden="true" /> : <ChevronLeft aria-hidden="true" />}
          </button>
          <span className="player-tip" role="presentation">{playerStrings.episodes}</span>
        </div>
      )}

      {!playbackError && (
        <div
          data-chrome
          data-hidden={!showUi}
          className="player-bottom player-fade"
          onMouseLeave={bumpActivity}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          <SeekBar
            positionSec={state.positionSec}
            durationSec={state.durationSec}
            bufferedSec={state.bufferedSec ?? 0}
            onSeek={(sec) => sendCommand({ type: 'seek', positionSec: sec })}
          />
          <div className="player-control-row">
            <div className="player-control-group">
              <ControlTip label={playLabel} align="start">
                <button type="button" className="player-button player-play" aria-label={playLabel} onClick={() => sendCommand({ type: 'togglePause' })}>
                  {state.paused || state.status === 'ended' ? <Play fill="currentColor" /> : <Pause fill="currentColor" />}
                </button>
              </ControlTip>
              <ControlTip label={playerStrings.seekBack10}>
                <button type="button" className="player-button player-skip" aria-label={playerStrings.seekBack10} onClick={() => sendCommand({ type: 'seekRelative', deltaSec: -10 })}>
                  <RotateCcw /> <span>−10</span>
                </button>
              </ControlTip>
              <ControlTip label={playerStrings.seekForward10}>
                <button type="button" className="player-button player-skip" aria-label={playerStrings.seekForward10} onClick={() => sendCommand({ type: 'seekRelative', deltaSec: 10 })}>
                  <RotateCw /> <span>+10</span>
                </button>
              </ControlTip>
              <div className="player-volume" data-open={volumeOpen} onWheel={handleVolumeWheel}>
                <ControlTip label={muteLabel}>
                  <button type="button" className="player-button" aria-label={muteLabel} aria-pressed={state.muted} onClick={() => sendCommand({ type: 'setMuted', muted: !state.muted })}>
                    <VolumeIcon />
                  </button>
                </ControlTip>
                <button type="button" className="player-button player-volume-disclosure" aria-label={playerStrings.volume} aria-controls="player-volume-level" aria-expanded={volumeOpen} onClick={() => setVolumeOpen(!volumeOpen)}>
                  <SlidersHorizontal />
                </button>
                <div id="player-volume-level" className="player-volume-popup">
                  <div className="player-volume-content">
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
                    />
                    <output aria-hidden="true">{state.muted ? '0%' : `${state.volume}%`}</output>
                  </div>
                </div>
              </div>
              <ControlTip label={state.durationSec > 0 ? playerStrings.remaining(formatRemainingTime(state.positionSec, state.durationSec)) : playerStrings.durationUnknown}>
                <div className="player-time" tabIndex={0} aria-label={`${playerStrings.elapsed}: ${formatTime(state.positionSec)}. ${state.durationSec > 0 ? `${playerStrings.duration}: ${formatTime(state.durationSec)}. ${playerStrings.remaining(formatRemainingTime(state.positionSec, state.durationSec))}` : playerStrings.durationUnknown}`}>
                  <span>{formatTime(state.positionSec)}</span>
                  <span aria-hidden="true"> / </span>
                  <span>{state.durationSec > 0 ? formatTime(state.durationSec) : '–:––'}</span>
                </div>
              </ControlTip>
            </div>
            <div className="player-control-group">
              <ControlTip label={playerStrings.audioAndSubs}>
                <button type="button" className="player-button" aria-label={playerStrings.audioAndSubs} aria-controls="player-tracks" aria-expanded={openPanel === 'tracks' && trackPage !== 'style'} onClick={(e) => togglePanel(e.currentTarget, 'tracks')}>
                  <Subtitles />
                </button>
              </ControlTip>
              {/* HDR is automatic (follows the Windows display HDR state): passive badge only. */}
              {state.hdrActive && (
                <span className="player-hdr" data-active="true" role="status" aria-label={playerStrings.hdrActive}>
                  {playerStrings.hdr}
                </span>
              )}
              <ControlTip label={playerStrings.settings} align="end">
                <button type="button" className="player-button" aria-label={playerStrings.settings} aria-controls="player-tracks" aria-expanded={openPanel === 'tracks' && trackPage === 'style'} onClick={(e) => togglePanel(e.currentTarget, 'tracks', 'style')}>
                  <Settings2 />
                </button>
              </ControlTip>
              <ControlTip label={fullscreenLabel} align="end">
                <button type="button" className="player-button" aria-label={fullscreenLabel} onClick={() => sendCommand({ type: 'toggleFullscreen' })}>
                  {state.fullscreen ? <Minimize /> : <Maximize />}
                </button>
              </ControlTip>
            </div>
          </div>
        </div>
      )}

      {/* Resize grip (bottom-right corner, hidden in fullscreen) */}
      {!state.fullscreen && !playbackError && (
        <div
          data-chrome
          data-hidden={!showUi}
          onMouseLeave={bumpActivity}
          role="separator"
          aria-label={playerStrings.resizeWindow}
          onPointerDown={(e) => startWindowDrag('resize', e)}
          onPointerMove={moveWindowDrag}
          onPointerUp={endWindowDrag}
          onPointerCancel={endWindowDrag}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          className="player-fade absolute bottom-0 right-0 z-30 size-[24px] cursor-nwse-resize touch-none"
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
