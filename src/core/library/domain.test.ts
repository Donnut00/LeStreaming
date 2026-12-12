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

it('computes stats from watched items using runtime hierarchy, 30-day window, and movie vs episode defaults', () => {
  const state = d.blankLibrary()
  const now = 40 * 86_400_000
  // Series A: ep1 has episode runtimeMin (50m = 3000s), ep2 has progress durationSec (2400s), ep3 uses series runtimeMin (40m = 2400s, watched > 30d ago)
  state.meta.ttA = {
    meta: { id: 'ttA', name: 'Serie A', type: 'series', poster: 'pA' },
    runtimeMin: 40,
    videos: [{ id: 'ttA:1:1', title: 'E1', season: 1, episode: 1, runtimeMin: 50 }]
  }
  state.watched['ttA:1:1'] = { metaId: 'ttA', videoId: 'ttA:1:1', watchedAt: now - 1000 }
  state.watched['ttA:1:2'] = { metaId: 'ttA', videoId: 'ttA:1:2', watchedAt: now - 5 * 86_400_000 }
  state.progress['ttA:1:2'] = { type: 'series', metaId: 'ttA', videoId: 'ttA:1:2', positionSec: 2300, durationSec: 2400, updatedAt: now - 5 * 86_400_000 }
  state.watched['ttA:1:3'] = { metaId: 'ttA', videoId: 'ttA:1:3', watchedAt: now - 35 * 86_400_000 }

  // Series B: ep1 has no runtime anywhere -> falls back to DEFAULT_EPISODE_RUNTIME_SEC (45m = 2700s)
  state.meta.ttB = { meta: { id: 'ttB', name: 'Serie B', type: 'series' } }
  state.watched['ttB:1:1'] = { metaId: 'ttB', videoId: 'ttB:1:1', watchedAt: now - 2 * 86_400_000 }

  // Movie M1: has explicit runtimeSec (7200s); Movie M2: unknown runtime -> falls back to DEFAULT_MOVIE_RUNTIME_SEC (110m = 6600s)
  state.meta.ttM1 = { meta: { id: 'ttM1', name: 'Film 1', type: 'movie' } }
  state.watched['ttM1'] = { metaId: 'ttM1', videoId: 'ttM1', watchedAt: now - 10 * 86_400_000, runtimeSec: 7200 }
  state.meta.ttM2 = { meta: { id: 'ttM2', name: 'Film 2', type: 'movie' } }
  state.watched['ttM2'] = { metaId: 'ttM2', videoId: 'ttM2', watchedAt: now - 31 * 86_400_000 }

  expect(d.stats(state, now)).toEqual({
    totalWatchSec: 3000 + 2400 + 2400 + 2700 + 7200 + 6600,
    last30DaysSec: 3000 + 2400 + 2700 + 7200,
    moviesCount: 2,
    episodesCount: 4,
    perSeries: [
      { metaId: 'ttA', name: 'Serie A', poster: 'pA', watchSec: 3000 + 2400 + 2400, episodesWatched: 3 },
      { metaId: 'ttB', name: 'Serie B', poster: undefined, watchSec: 2700, episodesWatched: 1 }
    ]
  })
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
