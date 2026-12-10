import { expect, it } from 'vitest'
import type { Episode, Progress } from '@shared/types'
import * as d from './domain'
const progress = (positionSec: number, durationSec = 100): Progress => ({ type: 'series', videoId: 'tt9:1:1', metaId: 'tt9', positionSec, durationSec, updatedAt: 123 })
const episode = (n: number): Episode => ({ id: `tt9:1:${n}`, title: `Episodio ${n}`, season: 1, episode: n })
const meta = { id: 'tt9', name: 'Serie', type: 'series' as const }

it('marks watched at 90 percent, not earlier or with unknown duration', () => {
  expect([d?.isWatched(progress(89.9)), d?.isWatched(progress(90)), d?.isWatched(progress(110, 0))]).toEqual([false, true, false])
})

it('prefers partial playback and otherwise queues the next episode', () => {
  const state = d?.blankLibrary()
  expect(state?.history).toEqual([])
  if (!d || !state) return
  state.meta.tt9 = { meta, videos: [episode(3), episode(1), episode(2)] }
  state.watched['tt9:1:1'] = { metaId: 'tt9', videoId: 'tt9:1:1', watchedAt: 100 }
  expect(d.continueWatching(state, 200)).toMatchObject([{ videoId: 'tt9:1:2', nextEpisode: episode(2) }])
  state.progress['tt9:1:2'] = { ...progress(5), videoId: 'tt9:1:2' }
  expect(d.continueWatching(state, 200)).toMatchObject([{ videoId: 'tt9:1:2', progress: { positionSec: 5 }, updatedAt: 123 }])
})

it('caps peaks by duration and separates the rolling 30-day window', () => {
  const state = d?.blankLibrary()
  expect(state?.history).toEqual([])
  if (!d || !state) return
  const now = 40 * 86_400_000
  state.meta.tt9 = { meta }
  state.watched['tt9:1:1'] = { metaId: 'tt9', videoId: 'tt9:1:1', watchedAt: now }
  state.peaks['tt9:1:1'] = progress(120)
  state.recent['tt9:1:1'] = { '0': progress(120), '39': { ...progress(25), updatedAt: now - 86_400_000 } }
  expect(d.stats(state, now)).toEqual({ totalWatchSec: 100, last30DaysSec: 25, moviesCount: 0, episodesCount: 1, perSeries: [{ metaId: 'tt9', name: 'Serie', poster: undefined, watchSec: 100, episodesWatched: 1 }] })
})

it('shows a single card per series, using the most recent in-progress episode (core#9)', () => {
  const state = d.blankLibrary()
  state.meta.tt9 = { meta, videos: [episode(1), episode(2), episode(3)] }
  state.progress['tt9:1:1'] = { ...progress(40), videoId: 'tt9:1:1', updatedAt: 100 }
  state.progress['tt9:1:2'] = { ...progress(50), videoId: 'tt9:1:2', updatedAt: 200 }
  expect(d.continueWatching(state, 300)).toMatchObject([{ videoId: 'tt9:1:2', progress: { positionSec: 50 } }])
})

it('a more recently watched episode supersedes an older unfinished one (core#9)', () => {
  const state = d.blankLibrary()
  state.meta.tt9 = { meta, videos: [episode(1), episode(2), episode(3)] }
  state.progress['tt9:1:1'] = { ...progress(40), videoId: 'tt9:1:1', updatedAt: 100 }
  state.watched['tt9:1:2'] = { metaId: 'tt9', videoId: 'tt9:1:2', watchedAt: 200 }
  expect(d.continueWatching(state, 300)).toMatchObject([{ videoId: 'tt9:1:3', nextEpisode: episode(3) }])
})

it('keeps the in-progress episode when the finished one has no next episode (N10)', () => {
  const state = d.blankLibrary()
  state.meta.tt9 = { meta, videos: [episode(1), episode(2)] }
  state.progress['tt9:1:1'] = { ...progress(40), videoId: 'tt9:1:1', updatedAt: 100 }
  state.watched['tt9:1:2'] = { metaId: 'tt9', videoId: 'tt9:1:2', watchedAt: 200 }
  expect(d.continueWatching(state, 300)).toMatchObject([{ videoId: 'tt9:1:1', progress: { positionSec: 40 } }])
})
