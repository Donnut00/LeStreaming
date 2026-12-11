import type { Chapter, SkipSegments } from './types'

const patterns = {
  intro: /(^|\s)(Intro|Introduction|OP|Opening|Sigla)(?![\s:]+End)(\s|:|$)/i,
  recap: /(^|\s)(Recap|Riassunto|Previously(?:\s+on)?)(?![\s:]+End)(\s|:|$)/i,
  credits: /(^|\s)(Credits?|ED|Ending|Outro|Titoli\s+di\s+coda)(?![\s:]+End)(\s|:|$)/i
} as const

export function detectChapterSegments(chapters: Chapter[], durationSec: number): SkipSegments {
  const sorted = chapters.filter((chapter) => Number.isFinite(chapter.timeSec)).sort((a, b) => a.timeSec - b.timeSec)
  const result: SkipSegments = {}
  for (const [index, chapter] of sorted.entries()) {
    const startSec = Math.max(0, chapter.timeSec)
    const nextChapter = sorted[index + 1]?.timeSec
    for (const kind of ['recap', 'intro', 'credits'] as const) {
      if (!result[kind] && patterns[kind].test(chapter.title)) {
        // shortcut: 50% duration cutoff for credits, upgrade if a title has mid-film credits
        if (kind === 'credits' && startSec < durationSec * 0.5) continue
        // Intro/recap need a following chapter boundary so a single 'Introduction' chapter never skips to EOF.
        const rawEnd = kind === 'credits' ? (nextChapter ?? durationSec) : nextChapter
        if (rawEnd === undefined) break
        const endSec = durationSec > 0 ? Math.min(rawEnd, durationSec) : rawEnd
        if (Number.isFinite(endSec) && endSec > startSec) {
          result[kind] = { startSec, endSec }
        }
        break
      }
    }
  }
  return result
}
