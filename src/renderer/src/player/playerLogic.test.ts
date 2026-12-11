import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, type Episode, type StreamCandidate } from '@shared/types'
import {
  detectChapterSegments,
  executeSubtitleSearch,
  findNextEpisode,
  formatChannels,
  formatEpisodeSubtitle,
  formatRemainingTime,
  formatSubDelayLabel,
  formatTime,
  getActiveSkipSegment,
  getAutoplayStep,
  getRetryStartAt,
  getNextSubTrackId,
  hasReachedRecognisedCredits,
  isInNextEpisodeWindow,
  mergeSkipSegments,
  pickStreamForBinge,
  resolveAndOpenEpisode,
  shouldAutoFetchExternalSub
} from './playerLogic'

describe('time formatting', () => {
  it('formats seconds as mm:ss or h:mm:ss', () => {
    expect(formatTime(0)).toBe('0:00')
    expect(formatTime(-5)).toBe('0:00')
    expect(formatTime(65)).toBe('1:05')
    expect(formatTime(3661)).toBe('1:01:01')
    expect(formatRemainingTime(65, 125)).toBe('-1:00')
    expect(formatRemainingTime(200, 125)).toBe('-0:00')
  })
})

describe('formatSubDelayLabel', () => {
  it('formats zero, positive (ritardo), and negative (anticipo) delays in Italian', () => {
    expect(formatSubDelayLabel(0)).toBe('Sincronizzati (0 s)')
    expect(formatSubDelayLabel(0.01)).toBe('Sincronizzati (0 s)')
    expect(formatSubDelayLabel(1.5)).toBe('Sottotitoli in ritardo di 1,5 s')
    expect(formatSubDelayLabel(-0.5)).toBe('Sottotitoli in anticipo di 0,5 s')
  })
})

describe('skip segments and chapter detection', () => {
  it('detects intro, recap, and credits chapters and computes active segment', () => {
    const segments = detectChapterSegments(
      [
        { title: 'Previously on', timeSec: 0 },
        { title: 'Opening', timeSec: 45 },
        { title: 'Act 1', timeSec: 135 },
        { title: 'End Credits', timeSec: 2500 }
      ],
      2700
    )
    expect(segments.recap).toEqual({ startSec: 0, endSec: 45 })
    expect(segments.intro).toEqual({ startSec: 45, endSec: 135 })
    expect(segments.credits).toEqual({ startSec: 2500, endSec: 2700 })

    expect(getActiveSkipSegment(segments, 10)?.kind).toBe('recap')
    expect(getActiveSkipSegment(segments, 60)?.kind).toBe('intro')
    expect(getActiveSkipSegment(segments, 134.8)).toBeNull()
    expect(getActiveSkipSegment(segments, 500)).toBeNull()

    expect(isInNextEpisodeWindow(segments, 2400, 2700)).toBe(false)
    expect(isInNextEpisodeWindow(segments, 2510, 2700)).toBe(true)
    expect(isInNextEpisodeWindow({}, 2675, 2700)).toBe(true)
    expect(isInNextEpisodeWindow({}, 15, 20)).toBe(false)
  })

  it('prefers remote segments over chapter fallback when merging', () => {
    const merged = mergeSkipSegments(
      { intro: { startSec: 50, endSec: 120 } },
      { intro: { startSec: 40, endSec: 100 }, credits: { startSec: 2400, endSec: 2600 } }
    )
    expect(merged.intro).toEqual({ startSec: 50, endSec: 120 })
    expect(merged.credits).toEqual({ startSec: 2400, endSec: 2600 })
  })
})

describe('next episode & stream selection', () => {
  const episodes: Episode[] = [
    { id: 'tt1:1:1', season: 1, episode: 1, title: 'Uno' },
    { id: 'tt1:1:2', season: 1, episode: 2, title: 'Due' },
    { id: 'tt1:2:1', season: 2, episode: 1, title: 'Nuova stagione' }
  ]

  it('selects next episode in videos order and returns null on last', () => {
    expect(findNextEpisode(episodes, episodes[0])).toEqual(episodes[1])
    expect(findNextEpisode(episodes, episodes[1])).toEqual(episodes[2])
    expect(findNextEpisode(episodes, episodes[2])).toBeNull()
  })

  it('picks stream matching bingeGroup else first', () => {
    const mk = (title: string, bingeGroup?: string): StreamCandidate => ({
      addonName: 'Torrentio',
      url: 'https://example.com/' + title,
      title,
      resolution: '1080p',
      hdr: null,
      remux: false,
      languages: ['ita'],
      cached: true,
      bingeGroup
    })
    const list = [mk('first', 'grp-a'), mk('second', 'grp-b')]
    expect(pickStreamForBinge(list, 'grp-b')?.title).toBe('second')
    expect(pickStreamForBinge(list, 'grp-c')?.title).toBe('first')
    expect(pickStreamForBinge([], 'grp-a')).toBeNull()
  })
})

describe('subtitles auto-fetch and cycling helpers', () => {
  it('decides auto-fetch based on subsMode, audio, and embedded subs', () => {
    const engAudio = [{ id: 1, type: 'audio' as const, lang: 'eng' }]
    const itaAudio = [{ id: 1, type: 'audio' as const, lang: 'ita' }]
    const itaSub = [{ id: 2, type: 'sub' as const, lang: 'it', external: false }]

    expect(shouldAutoFetchExternalSub(DEFAULT_SETTINGS, engAudio, 1, [])).toBe(true)
    expect(shouldAutoFetchExternalSub(DEFAULT_SETTINGS, itaAudio, 1, [])).toBe(false)
    expect(shouldAutoFetchExternalSub(DEFAULT_SETTINGS, engAudio, 1, itaSub)).toBe(false)
    expect(
      shouldAutoFetchExternalSub({ ...DEFAULT_SETTINGS, subsMode: 'always' }, itaAudio, 1, [])
    ).toBe(true)
    expect(
      shouldAutoFetchExternalSub({ ...DEFAULT_SETTINGS, subsMode: 'off' }, engAudio, 1, [])
    ).toBe(false)
  })

  it('cycles subtitle tracks cleanly including turning off after last', () => {
    const tracks = [
      { id: 1, type: 'sub' as const },
      { id: 3, type: 'sub' as const }
    ]
    expect(getNextSubTrackId(tracks, null)).toBe(1)
    expect(getNextSubTrackId(tracks, 1)).toBe(3)
    expect(getNextSubTrackId(tracks, 3)).toBeNull()
  })

  it('formats channels and episode subtitle', () => {
    expect(formatChannels(6)).toBe('5.1')
    expect(formatChannels(2)).toBe('2.0')
    expect(formatEpisodeSubtitle({ id: 'x', season: 1, episode: 2, title: 'Pilota' })).toBe(
      'S1 · E2 – Pilota'
    )
  })
})

describe('getAutoplayStep (#4)', () => {
  const base = {
    countdownSec: 3,
    hasNext: true,
    resolving: false,
    hasError: false,
    paused: false,
    status: 'playing'
  }
  it('ticks, waits and plays according to state', () => {
    expect(getAutoplayStep(base)).toBe('tick')
    expect(getAutoplayStep({ ...base, countdownSec: 0 })).toBe('play')
    expect(getAutoplayStep({ ...base, countdownSec: 0, resolving: true })).toBe('wait')
    expect(getAutoplayStep({ ...base, paused: true })).toBe('wait')
    expect(getAutoplayStep({ ...base, paused: true, status: 'ended', countdownSec: 0 })).toBe('play')
  })
  it('never re-triggers after a resolution error (no endless stream search)', () => {
    expect(getAutoplayStep({ ...base, countdownSec: 0, hasError: true })).toBe('idle')
    expect(getAutoplayStep({ ...base, countdownSec: null })).toBe('idle')
    expect(getAutoplayStep({ ...base, hasNext: false })).toBe('idle')
  })
})

describe('getRetryStartAt (#20)', () => {
  it('resumes from the reached position, else from the original start', () => {
    expect(getRetryStartAt(4800.7, 10)).toBe(4800)
    expect(getRetryStartAt(2, 120)).toBe(120)
    expect(getRetryStartAt(0, undefined)).toBeUndefined()
  })
})

describe('executeSubtitleSearch (audit#4)', () => {
  it('drops stale E1 results and loading clear when E2 responds first', async () => {
    let currentSeq = 1
    let token = 0
    let resolveE1!: (subs: Array<{ id: string; url: string; lang: string }>) => void
    let resolveE2!: (subs: Array<{ id: string; url: string; lang: string }>) => void
    const e1Promise = new Promise<Array<{ id: string; url: string; lang: string }>>((r) => { resolveE1 = r })
    const e2Promise = new Promise<Array<{ id: string; url: string; lang: string }>>((r) => { resolveE2 = r })

    let loading = false
    const applied: string[] = []
    const autoSelected: string[] = []

    const startSearch = (seq: number, find: () => Promise<Array<{ id: string; url: string; lang: string }>>) => {
      const myToken = ++token
      return executeSubtitleSearch({
        find,
        autoAddBest: true,
        isCurrent: () => currentSeq === seq && token === myToken,
        onStart: () => { loading = true },
        onResults: (results, autoSelect) => {
          applied.push(...results.map((r) => r.id))
          if (autoSelect) autoSelected.push(autoSelect.id)
        },
        onError: () => { applied.push('error') },
        onFinish: () => { loading = false }
      })
    }

    const p1 = startSearch(1, () => e1Promise)
    expect(loading).toBe(true)
    currentSeq = 2
    const p2 = startSearch(2, () => e2Promise)

    resolveE2([{ id: 'e2-sub', url: 'https://e2', lang: 'ita' }])
    await p2
    expect(applied).toEqual(['e2-sub'])
    expect(autoSelected).toEqual(['e2-sub'])
    expect(loading).toBe(false)

    // Keep E2 loading active when a third search starts before E1 settles
    loading = true
    const p3 = startSearch(2, () => new Promise(() => {}))
    void p3
    resolveE1([{ id: 'e1-sub', url: 'https://e1', lang: 'ita' }])
    await p1
    expect(applied).toEqual(['e2-sub'])
    expect(autoSelected).toEqual(['e2-sub'])
    expect(loading).toBe(true)
  })
})

describe('resolveAndOpenEpisode (audit#7)', () => {
  const stream: StreamCandidate = {
    addonName: 'Torrentio',
    url: 'https://example.com/stream',
    title: '1080p',
    resolution: '1080p',
    hdr: null,
    remux: false,
    languages: ['ita'],
    cached: true
  }

  it('does not open the file or show an error when cancelled while streamsFind is pending', async () => {
    let resolveFind!: (streams: StreamCandidate[]) => void
    const deferred = new Promise<StreamCandidate[]>((r) => { resolveFind = r })
    let active = true
    let opened = false
    let failed = false
    let loading = false

    const run = resolveAndOpenEpisode({
      findStreams: () => deferred,
      isCurrent: () => active,
      onStart: () => { loading = true },
      onOpen: async () => { opened = true },
      onFail: () => { failed = true },
      onFinish: () => { loading = false }
    })
    expect(loading).toBe(true)

    // User clicks Annulla before streamsFind resolves
    active = false
    loading = false
    resolveFind([stream])
    await run

    expect(opened).toBe(false)
    expect(failed).toBe(false)
    expect(loading).toBe(false)
  })

  it('does not show an error when streamsFind rejects after cancellation', async () => {
    let rejectFind!: (err: Error) => void
    const deferred = new Promise<StreamCandidate[]>((_, r) => { rejectFind = r })
    let active = true
    let failed = false

    const run = resolveAndOpenEpisode({
      findStreams: () => deferred,
      isCurrent: () => active,
      onStart: () => {},
      onOpen: async () => {},
      onFail: () => { failed = true },
      onFinish: () => {}
    })
    active = false
    rejectFind(new Error('network'))
    await run
    expect(failed).toBe(false)
  })
})

describe('hasReachedRecognisedCredits (audit#5)', () => {
  it('returns true only when position reaches a recognised credits segment, ignoring generic fallback', () => {
    const withCredits = { credits: { startSec: 1020, endSec: 1200 } }
    expect(hasReachedRecognisedCredits(withCredits, 1020)).toBe(true)
    expect(hasReachedRecognisedCredits(withCredits, 1019.9)).toBe(false)
    expect(hasReachedRecognisedCredits({}, 1190)).toBe(false)
    expect(hasReachedRecognisedCredits({ intro: { startSec: 0, endSec: 60 } }, 30)).toBe(false)
  })
})
