import { describe, expect, it } from 'vitest'
import { shouldSaveProgress, srtToVtt } from './webPlayerLogic'

describe('web player helpers', () => {
  it('converts and shifts subtitles, clamping negative times', () => {
    expect(srtToVtt('1\n00:00:00,200 --> 00:00:02,000\nCiao', -0.5)).toContain('00:00:00.000 --> 00:00:01.500')
    expect(srtToVtt('1\n00:00:01,000 --> 00:00:02,000\nCiao', 0.5)).toContain('00:00:01.500 --> 00:00:02.500')
  })
  it('saves only valid media positions', () => {
    expect(shouldSaveProgress(12, 100)).toBe(true)
    expect(shouldSaveProgress(0, NaN)).toBe(false)
    expect(shouldSaveProgress(-1, 100)).toBe(false)
  })
})
