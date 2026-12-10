import { expect, test } from 'vitest'
import { detectChapterSegments } from './skipChapters'

test('detects recap, Italian intro and credits without treating opening end as intro', () => {
  expect(detectChapterSegments([
    { title: 'Opening End', timeSec: 0 }, { title: 'Previously on', timeSec: 10 },
    { title: 'Sigla', timeSec: 35 }, { title: 'Parte 1', timeSec: 60 }, { title: 'Titoli di coda', timeSec: 120 }
  ], 150)).toEqual({ recap: { startSec: 10, endSec: 35 }, intro: { startSec: 35, endSec: 60 }, credits: { startSec: 120, endSec: 150 } })
})
