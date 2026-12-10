import { describe, expect, it } from 'vitest'
import { formatClock, formatDate, formatHoursMinutes, formatRuntime, formatSize, percent } from './format'

describe('format', () => {
  it('formatClock', () => {
    expect(formatClock(0)).toBe('0:00')
    expect(formatClock(1395)).toBe('23:15')
    expect(formatClock(3725)).toBe('1:02:05')
    expect(formatClock(-5)).toBe('0:00')
    expect(formatClock(NaN)).toBe('0:00')
  })
  it('formatHoursMinutes', () => {
    expect(formatHoursMinutes(0)).toBe('0 min')
    expect(formatHoursMinutes(45 * 60)).toBe('45 min')
    expect(formatHoursMinutes(3 * 3600 + 5 * 60)).toBe('3 h 05 min')
  })
  it('formatRuntime', () => {
    expect(formatRuntime(undefined)).toBe('')
    expect(formatRuntime(148)).toBe('2 h 28 min')
  })
  it('formatSize', () => {
    expect(formatSize(undefined)).toBe('')
    expect(formatSize(4.5 * 1024 ** 3)).toBe('4,5 GB')
    expect(formatSize(700 * 1024 ** 2)).toBe('700 MB')
  })
  it('formatDate', () => {
    expect(formatDate('2021-03-12T00:00:00.000Z')).toBe('12 mar 2021')
    expect(formatDate('boh')).toBe('')
  })
  it('percent', () => {
    expect(percent(50, 200)).toBe(25)
    expect(percent(10, 0)).toBe(0)
    expect(percent(500, 100)).toBe(100)
  })
})
