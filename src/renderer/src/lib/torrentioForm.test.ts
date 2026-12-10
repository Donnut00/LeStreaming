import { describe, expect, it } from 'vitest'
import { parseLimitInput, parseSize, validateAndBuildSize } from './torrentioForm'

describe('torrentioForm helpers', () => {
  it('parses sizefilter strings', () => {
    expect(parseSize('15GB,4GB')).toEqual({ movie: '15', series: '4' })
    expect(parseSize(undefined)).toEqual({ movie: '', series: '' })
  })

  it('validates and builds sizefilter with comma or dot decimals', () => {
    expect(validateAndBuildSize('', '')).toEqual({ ok: true, value: undefined })
    expect(validateAndBuildSize('15', '4,5')).toEqual({ ok: true, value: '15GB,4.5GB' })
    expect(validateAndBuildSize('10', '')).toEqual({ ok: true, value: '10GB,10GB' })
    expect(validateAndBuildSize('abc', '4').ok).toBe(false)
    expect(validateAndBuildSize('0', '4').ok).toBe(false)
    expect(validateAndBuildSize('-2', '').ok).toBe(false)
  })

  it('treats 0 or empty limit as no limit', () => {
    expect(parseLimitInput('')).toBeUndefined()
    expect(parseLimitInput('0')).toBeUndefined()
    expect(parseLimitInput('-3')).toBeUndefined()
    expect(parseLimitInput('5')).toBe(5)
  })
})
