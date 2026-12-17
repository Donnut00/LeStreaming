import { describe, expect, it } from 'vitest'
import type { PlayerState } from '@shared/types'
import {
  createInitialPlayerState,
  reduceEndFile,
  reduceFileLoaded,
  reduceMpvProperty
} from './stateReducer'

describe('player stateReducer', () => {
  it('reduces playback, buffering, tracks, chapters, and HDR properties cleanly', () => {
    let state = createInitialPlayerState({ volume: 80, hdrEnabled: true })
    expect(state.status).toBe('loading')

    state = reduceFileLoaded(state)
    expect(state.status).toBe('playing')
    expect(state.fileLoaded).toBe(true)

    state = reduceMpvProperty(state, 'duration', 5400, { hdrEnabled: true })
    state = reduceMpvProperty(state, 'time-pos', 120.4, { hdrEnabled: true })
    state = reduceMpvProperty(state, 'demuxer-cache-time', 180.2, { hdrEnabled: true })
    state = reduceMpvProperty(state, 'pause', true, { hdrEnabled: true })
    expect(state.durationSec).toBe(5400)
    expect(state.positionSec).toBe(120.4)
    expect(state.bufferedSec).toBe(180.2)
    expect(state.paused).toBe(true)
    expect(state.status).toBe('paused')

    state = reduceMpvProperty(state, 'paused-for-cache', true, { hdrEnabled: true })
    state = reduceMpvProperty(state, 'cache-buffering-state', 42.6, { hdrEnabled: true })
    expect(state.status).toBe('buffering')
    expect(state.bufferingPct).toBe(43)

    state = reduceMpvProperty(state, 'paused-for-cache', false, { hdrEnabled: true })
    expect(state.status).toBe('paused')

    state = reduceMpvProperty(
      state,
      'track-list',
      [
        { id: 1, type: 'video', codec: 'hevc' },
        {
          id: 1,
          type: 'audio',
          lang: 'ita',
          title: 'Italiano 5.1',
          codec: 'eac3',
          'demux-channel-count': 6,
          default: true
        },
        {
          id: 2,
          type: 'sub',
          lang: 'ita',
          title: 'Italiano',
          external: false
        },
        {
          id: 3,
          type: 'sub',
          lang: 'eng',
          title: 'OpenSubtitles',
          external: true,
          'external-filename': 'https://subs.example/en.srt'
        }
      ],
      { hdrEnabled: true }
    )
    expect(state.audioTracks).toHaveLength(1)
    expect(state.audioTracks[0].channels).toBe(6)
    expect(state.subTracks).toHaveLength(2)
    expect(state.subTracks[0].external).toBe(false)
    expect(state.subTracks[1].externalFilename).toBe('https://subs.example/en.srt')

    state = reduceMpvProperty(state, 'aid', 1, { hdrEnabled: true })
    state = reduceMpvProperty(state, 'sid', false, { hdrEnabled: true })
    state = reduceMpvProperty(state, 'sub-delay', -1.5, { hdrEnabled: true })
    expect(state.selectedAid).toBe(1)
    expect(state.selectedSid).toBeNull()
    expect(state.subDelay).toBe(-1.5)

    state = reduceMpvProperty(
      state,
      'chapter-list',
      [
        { title: 'Intro', time: 10 },
        { title: 'Episode', time: 95 }
      ],
      { hdrEnabled: true }
    )
    expect(state.chapters).toEqual([
      { title: 'Intro', timeSec: 10 },
      { title: 'Episode', timeSec: 95 }
    ])

    state = reduceMpvProperty(state, 'video-params', { gamma: 'pq' }, { hdrEnabled: true })
    expect(state.hdrActive).toBe(true)

    state = reduceMpvProperty(state, 'video-params', { gamma: 'pq' }, { hdrEnabled: false })
    expect(state.hdrActive).toBe(false)

    state = reduceMpvProperty(state, 'video-params', { gamma: 'bt.1886' }, { hdrEnabled: true })
    expect(state.hdrActive).toBe(false)
  })

  it('handles end-file eof and error states', () => {
    const base = reduceFileLoaded(createInitialPlayerState())
    const ended = reduceEndFile(base, 'eof')
    expect(ended.status).toBe('ended')

    const errored = reduceEndFile(base, 'error')
    expect(errored.status).toBe('error')
    expect(errored.error).toContain('Impossibile riprodurre')
  })

  it('treats eof-reached=true as ended once loaded, and ignores it before load (#1)', () => {
    const ctx = { hdrEnabled: true }
    const loading = createInitialPlayerState()
    expect(reduceMpvProperty(loading, 'eof-reached', true, ctx).status).toBe('loading')

    const playing = reduceFileLoaded(loading)
    const ended = reduceMpvProperty(playing, 'eof-reached', true, ctx)
    expect(ended.status).toBe('ended')
    expect(ended.paused).toBe(true)
    // pause=true arriving after eof keeps "ended"
    expect(reduceMpvProperty(ended, 'pause', true, ctx).status).toBe('ended')
    // eof-reached reset to false (new file / seek back) leaves ended
    expect(reduceMpvProperty(ended, 'eof-reached', false, ctx).status).not.toBe('ended')
    // false while playing is a no-op
    expect(reduceMpvProperty(playing, 'eof-reached', false, ctx)).toBe(playing)
  })

  it('hdrActive requires HDR enabled, PQ/HLG source and (when known) PQ/HLG output (#14)', () => {
    let state = reduceFileLoaded(createInitialPlayerState())
    state = reduceMpvProperty(state, 'video-params', { gamma: 'pq' }, { hdrEnabled: true })
    expect(state.hdrActive).toBe(true)
    // SDR output (tone-mapped): not active
    state = reduceMpvProperty(state, 'video-target-params', { gamma: 'gamma2.2' }, {
      hdrEnabled: true,
      lastVideoGamma: 'pq',
      lastTargetGamma: 'gamma2.2'
    })
    expect(state.hdrActive).toBe(false)
    state = reduceMpvProperty(state, 'video-target-params', { gamma: 'pq' }, {
      hdrEnabled: true,
      lastVideoGamma: 'pq',
      lastTargetGamma: 'pq'
    })
    expect(state.hdrActive).toBe(true)
    state = reduceMpvProperty(state, 'video-target-params', { gamma: 'pq' }, {
      hdrEnabled: false,
      lastVideoGamma: 'pq',
      lastTargetGamma: 'pq'
    })
    expect(state.hdrActive).toBe(false)
  })

  describe('track selection', () => {
    const ctx = { hdrEnabled: true }
    const list = [
      { id: 1, type: 'audio', selected: false },
      { id: 2, type: 'audio', selected: true },
      { id: 3, type: 'sub', selected: true }
    ]

    it('takes selection from track-list `selected` on an empty state', () => {
      const s = reduceMpvProperty(createInitialPlayerState(), 'track-list', list, ctx)
      expect(s.selectedAid).toBe(2)
      expect(s.selectedSid).toBe(3)
    })

    it("keeps selection on 'auto'", () => {
      let s = reduceMpvProperty(createInitialPlayerState(), 'track-list', list, ctx)
      s = reduceMpvProperty(s, 'aid', 'auto', ctx)
      s = reduceMpvProperty(s, 'sid', 'auto', ctx)
      expect([s.selectedAid, s.selectedSid]).toEqual([2, 3])
    })

    it('parses numeric strings and clears on no/false', () => {
      let s = createInitialPlayerState()
      s = reduceMpvProperty(s, 'aid', '2', ctx)
      s = reduceMpvProperty(s, 'sid', '3', ctx)
      expect([s.selectedAid, s.selectedSid]).toEqual([2, 3])
      s = reduceMpvProperty(s, 'sid', 'no', ctx)
      expect(s.selectedSid).toBeNull()
      s = reduceMpvProperty(s, 'sid', '3', ctx)
      s = reduceMpvProperty(s, 'sid', false, ctx)
      expect(s.selectedSid).toBeNull()
    })

    it('preserves selection when track-list has no `selected` flag', () => {
      let s: PlayerState = { ...createInitialPlayerState(), selectedAid: 1, selectedSid: 4 }
      s = reduceMpvProperty(s, 'track-list', [{ id: 1, type: 'audio' }, { id: 4, type: 'sub' }], ctx)
      expect([s.selectedAid, s.selectedSid]).toEqual([1, 4])
    })
  })
})
