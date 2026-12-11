import { describe, expect, it } from 'vitest'
import { predictWebPlayback } from './webPlayback'

describe('predictWebPlayback', () => {
  it('flags unsupported containers and audio or video codec hints', () => {
    for (const name of ['film.mkv', 'film x265.mp4', 'film H.265.mp4', 'film EAC3.mp4', 'film DTS.mp4', 'film Atmos.mp4']) {
      expect(predictWebPlayback(name)).not.toBeNull()
    }
  })
  it('accepts ordinary MP4 and uses canPlayType when supplied', () => {
    expect(predictWebPlayback('film.mp4')).toBeNull()
    expect(predictWebPlayback('film.mp4', 'video/mp4', () => '')).toBe('video/mp4')
    expect(predictWebPlayback('film.mp4', 'video/mp4', () => 'probably')).toBeNull()
  })
})
