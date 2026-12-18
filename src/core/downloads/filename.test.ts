import path from 'node:path'
import { expect, it } from 'vitest'
import { buildDownloadFilename, ensureUniquePath, parseContentDispositionFilename, sanitizeFilename } from './filename'

it('parses and sanitizes filenames, retaining a video extension', () => {
  expect(parseContentDispositionFilename("attachment; filename*=UTF-8''Caf%C3%A8.mkv")).toBe('Cafè.mkv')
  expect(sanitizeFilename('../CON.mkv')).toBe('_CON.mkv')
  expect(buildDownloadFilename({ title: 'Film', streamFilename: 'video.mp4' })).toBe('Film.mp4')
  expect(buildDownloadFilename({ title: 'Movie', streamFilename: 'Movie.2020.1080p.BluRay' })).toBe('Movie.2020.1080p.BluRay.mkv')
  expect(sanitizeFilename('a'.repeat(200) + '.mkv').length).toBe(160)
})
it('avoids existing files and partials and rejects traversal', () => {
  expect(ensureUniquePath('/tmp/downloads', 'a.mkv', (p) => p.endsWith('a.mkv.part'))).toBe(path.resolve('/tmp/downloads', 'a (2).mkv'))
  expect(() => ensureUniquePath('/tmp/downloads', '../escape.mkv', () => false)).toThrow()
})
it('keeps non-video dotted suffixes and handles root and long directories', () => {
  expect(sanitizeFilename('Movie.2020.1080p.BluRay')).toBe('Movie.2020.1080p.BluRay.mkv')
  expect(ensureUniquePath('/', 'a.mkv', () => false)).toBe(path.resolve('/', 'a.mkv'))
  const long = ensureUniquePath('/tmp/' + 'd'.repeat(180), 'x'.repeat(160) + '.mkv', () => false)
  expect(long.length).toBeLessThanOrEqual(240)
  expect(long.endsWith('.mkv')).toBe(true)
})
