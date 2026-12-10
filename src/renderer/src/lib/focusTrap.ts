import { useEffect, type RefObject } from 'react'

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])'
].join(', ')

export function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => !el.hasAttribute('disabled') && el.getAttribute('aria-hidden') !== 'true'
  )
}

/** Traps Tab/Shift+Tab inside `containerRef`, handles Escape, and restores focus on close. */
export function useFocusTrap(
  containerRef: RefObject<HTMLElement | null>,
  active: boolean,
  onEscape?: () => void
): void {
  useEffect(() => {
    if (!active) return
    const container = containerRef.current
    if (!container) return
    const prev = document.activeElement as HTMLElement | null
    const focusables = getFocusableElements(container)
    ;(focusables[0] ?? container).focus()

    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        if (onEscape) {
          e.preventDefault()
          onEscape()
        }
        return
      }
      if (e.key !== 'Tab') return
      const items = getFocusableElements(container)
      if (items.length === 0) {
        e.preventDefault()
        container.focus()
        return
      }
      const first = items[0]
      const last = items[items.length - 1]
      const current = document.activeElement as HTMLElement | null
      if (e.shiftKey) {
        if (!current || current === first || !container.contains(current)) {
          e.preventDefault()
          last.focus()
        }
      } else if (!current || current === last || !container.contains(current)) {
        e.preventDefault()
        first.focus()
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      if (prev && typeof prev.focus === 'function' && document.contains(prev)) {
        prev.focus()
      }
    }
  }, [containerRef, active, onEscape])
}

export interface BoxRect {
  top: number
  left: number
  width: number
  height: number
}

export interface BubblePosition {
  top: number
  left: number
  maxHeight: number
}

/** Positions a coach-mark bubble near targetRect while clamping both axes inside the viewport. */
export function clampCoachBubble(
  target: BoxRect,
  bubble: { width: number; height: number },
  viewport: { width: number; height: number },
  margin = 16
): BubblePosition {
  const maxHeight = Math.max(120, viewport.height - margin * 2)
  const h = Math.min(bubble.height, maxHeight)
  const w = Math.min(bubble.width, Math.max(160, viewport.width - margin * 2))
  const gap = 16

  const belowTop = target.top + target.height + gap
  const aboveTop = target.top - gap - h
  let top: number
  if (belowTop + h <= viewport.height - margin) {
    top = belowTop
  } else if (aboveTop >= margin) {
    top = aboveTop
  } else {
    top = Math.max(margin, Math.min(belowTop, viewport.height - margin - h))
  }

  const left = Math.max(margin, Math.min(target.left, viewport.width - margin - w))
  return { top, left, maxHeight }
}
