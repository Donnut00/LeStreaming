import { expect, test } from 'vitest'
import { detectChapterSegments } from './skipChapters'

test('detects recap, Italian intro and credits without treating opening end as intro', () => {
  expect(detectChapterSegments([
    { title: 'Opening End', timeSec: 0 }, { title: 'Previously on', timeSec: 10 },
    { title: 'Sigla', timeSec: 35 }, { title: 'Parte 1', timeSec: 60 }, { title: 'Titoli di coda', timeSec: 120 }
  ], 150)).toEqual({ recap: { startSec: 10, endSec: 35 }, intro: { startSec: 35, endSec: 60 }, credits: { startSec: 120, endSec: 150 } })
})

test('requires a following chapter for intro/recap while allowing credits to end at duration', () => {
  expect(detectChapterSegments([{ title: 'Introduction', timeSec: 0 }], 5400)).toEqual({})
  expect(detectChapterSegments([{ title: 'Recap', timeSec: 0 }], 5400)).toEqual({})
  expect(detectChapterSegments([{ title: 'Credits', timeSec: 5000 }], 5400)).toEqual({
    credits: { startSec: 5000, endSec: 5400 }
  })
})

test('ignores early Credits and Opening Credits while keeping real Credits near end', () => {
  expect(detectChapterSegments([
    { title: 'Intro', timeSec: 0 },
    { title: 'Opening Credits', timeSec: 30 },
    { title: 'Part 1', timeSec: 120 },
    { title: 'Credits', timeSec: 5000 }
  ], 5400)).toEqual({
    intro: { startSec: 0, endSec: 30 },
    credits: { startSec: 5000, endSec: 5400 }
  })
  expect(detectChapterSegments([
    { title: 'Credits', timeSec: 0 },
    { title: 'Part 1', timeSec: 120 }
  ], 5400)).toEqual({})
})
