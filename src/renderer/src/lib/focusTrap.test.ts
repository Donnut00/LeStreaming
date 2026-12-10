import { describe, expect, it } from 'vitest'
import { clampCoachBubble } from './focusTrap'

describe('clampCoachBubble', () => {
  it('places bubble below target when space is available', () => {
    const pos = clampCoachBubble(
      { top: 100, left: 80, width: 200, height: 60 },
      { width: 400, height: 220 },
      { width: 1280, height: 800 }
    )
    expect(pos).toEqual({ top: 176, left: 80, maxHeight: 768 })
  })

  it('flips above target when below would overflow viewport', () => {
    const pos = clampCoachBubble(
      { top: 620, left: 80, width: 200, height: 80 },
      { width: 400, height: 220 },
      { width: 1280, height: 800 }
    )
    expect(pos.top).toBe(384)
    expect(pos.left).toBe(80)
  })

  it('clamps both coordinates inside viewport on tall targets and large fonts', () => {
    const pos = clampCoachBubble(
      { top: 40, left: 950, width: 300, height: 700 },
      { width: 520, height: 420 },
      { width: 1024, height: 600 }
    )
    expect(pos.left).toBe(1024 - 16 - 520)
    expect(pos.top).toBeGreaterThanOrEqual(16)
    expect(pos.top + Math.min(420, pos.maxHeight)).toBeLessThanOrEqual(600 - 16)
  })
})
