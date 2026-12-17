import { describe, expect, it } from 'vitest'
import { computePopoverPosition, extractTitleScore, isExternalScrollTarget, shouldInterceptPrimaryClick, shouldSuppressTriggerPointerDown } from './QuickRatingPopover'

const box = (left: number, top: number, width = 100, height = 150) => ({ left, top, width, height, right: left + width, bottom: top + height })
const size = { width: 320, height: 240 }
const vp = { width: 1280, height: 800 }

describe('computePopoverPosition', () => {
  it('centra sotto l\'ancora', () => {
    expect(computePopoverPosition(box(500, 100), size, vp)).toEqual({ left: 390, top: 258 })
  })
  it('passa sopra vicino al bordo inferiore', () => {
    expect(computePopoverPosition(box(500, 600), size, vp)).toEqual({ left: 390, top: 352 })
  })
  it('clampa a sinistra e a destra', () => {
    expect(computePopoverPosition(box(0, 100), size, vp).left).toBe(8)
    expect(computePopoverPosition(box(1200, 100), size, vp).left).toBe(1280 - 320 - 8)
  })
  it('clampa su viewport minuscolo', () => {
    expect(computePopoverPosition(box(10, 10), size, { width: 200, height: 100 })).toEqual({ left: 8, top: 8 })
  })
})

describe('review regressions', () => {
  const ev = (o = {}) => ({ button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...o })
  it('sopprime solo il click primario sul trigger', () => {
    expect(shouldSuppressTriggerPointerDown(ev(), true)).toBe(true)
    expect(shouldSuppressTriggerPointerDown(ev(), false)).toBe(false)
    for (const o of [{ button: 2 }, { ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }]) {
      expect(shouldSuppressTriggerPointerDown(ev(o), true)).toBe(false)
    }
  })
  it('distingue scroll interno ed esterno', () => {
    class TestNode {}
    const original = globalThis.Node
    Object.assign(globalThis, { Node: TestNode })
    try {
      const inside = new TestNode() as Node
      const outside = new TestNode() as Node
      const popover = { contains: (node: Node) => node === inside }
      expect(isExternalScrollTarget(inside, popover)).toBe(false)
      expect(isExternalScrollTarget(outside, popover)).toBe(true)
      expect(isExternalScrollTarget(null, popover)).toBe(true)
    } finally {
      if (original === undefined) Reflect.deleteProperty(globalThis, 'Node')
      else Object.assign(globalThis, { Node: original })
    }
  })
  it('estrae solo il voto del titolo', () => {
    expect(extractTitleScore([{ kind: 'episode', score: 9 }, { kind: 'title', score: 7 }])).toBe(7)
    expect(extractTitleScore([{ kind: 'episode', score: 9 }])).toBeNull()
    expect(extractTitleScore([])).toBeNull()
  })
})

describe('shouldInterceptPrimaryClick', () => {
  const ev = (o = {}) => ({ button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...o })
  it('click sinistro puro', () => expect(shouldInterceptPrimaryClick(ev())).toBe(true))
  it.each([{ button: 1 }, { button: 2 }, { ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }])('false con %o', (o) =>
    expect(shouldInterceptPrimaryClick(ev(o))).toBe(false))
})
