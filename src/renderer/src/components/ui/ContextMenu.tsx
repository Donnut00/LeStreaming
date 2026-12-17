import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

export interface ContextMenuItem {
  /** Stable key. */
  id: string
  label: string
  icon?: ReactNode
  onSelect: () => void
  disabled?: boolean
  danger?: boolean
}

export interface ContextMenuSection {
  /** Optional small heading above the items. */
  title?: string
  items?: ContextMenuItem[]
  /** Free content (e.g. a score control) rendered inside the section. */
  content?: ReactNode
}

interface OpenState {
  x: number
  y: number
  sections: ContextMenuSection[]
}

/**
 * Right-click (and Shift+F10 / ContextMenu key) menu.
 * Usage:
 *   const menu = useContextMenu()
 *   <div onContextMenu={(e) => menu.open(e, sections)} onKeyDown={menu.keyHandler(sections)} />
 *   {menu.element}
 */
export function useContextMenu(): {
  open: (event: { clientX: number; clientY: number; preventDefault: () => void }, sections: ContextMenuSection[]) => void
  openAt: (x: number, y: number, sections: ContextMenuSection[]) => void
  keyHandler: (sections: ContextMenuSection[] | (() => ContextMenuSection[])) => (event: React.KeyboardEvent<HTMLElement>) => void
  close: () => void
  isOpen: boolean
  element: JSX.Element | null
} {
  const [state, setState] = useState<OpenState | null>(null)
  const restoreFocus = useRef<HTMLElement | null>(null)

  const openAt = useCallback((x: number, y: number, sections: ContextMenuSection[]) => {
    restoreFocus.current = document.activeElement as HTMLElement | null
    setState({ x, y, sections })
  }, [])

  const open = useCallback(
    (event: { clientX: number; clientY: number; preventDefault: () => void }, sections: ContextMenuSection[]) => {
      event.preventDefault()
      openAt(event.clientX, event.clientY, sections)
    },
    [openAt]
  )

  const close = useCallback(() => {
    setState(null)
    restoreFocus.current?.focus?.()
  }, [])

  const keyHandler = useCallback(
    (sections: ContextMenuSection[] | (() => ContextMenuSection[])) => (event: React.KeyboardEvent<HTMLElement>) => {
      if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
        event.preventDefault()
        const rect = event.currentTarget.getBoundingClientRect()
        openAt(rect.left + 16, rect.top + 16, typeof sections === 'function' ? sections() : sections)
      }
    },
    [openAt]
  )

  const element = state ? <ContextMenuPopup state={state} onClose={close} /> : null
  return { open, openAt, keyHandler, close, isOpen: state !== null, element }
}

function ContextMenuPopup({ state, onClose }: { state: OpenState; onClose: () => void }): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: state.x, top: state.y })

  // Keep the menu inside the window.
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const margin = 8
    const clampPos = (): void => {
      const { width, height } = el.getBoundingClientRect()
      const left = Math.max(margin, Math.min(state.x, window.innerWidth - width - margin))
      const top = Math.max(margin, Math.min(state.y, window.innerHeight - height - margin))
      setPos((prev) => (prev.left === left && prev.top === top ? prev : { left, top }))
    }
    clampPos()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(clampPos)
    ro.observe(el)
    return () => ro.disconnect()
  }, [state.x, state.y])

  useEffect(() => {
    const el = ref.current
    el?.querySelector<HTMLElement>('[role="menuitem"]:not([disabled]), button, [tabindex="0"]')?.focus()
    const onDown = (e: MouseEvent): void => {
      if (el && !el.contains(e.target as Node)) onClose()
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
        return
      }
      if (e.key === 'Tab' && !(e.target instanceof HTMLElement && e.target.closest('[role="group"]'))) {
        e.preventDefault()
        onClose()
        return
      }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
      // Native controls in free-content sections own their directional keys.
      if (e.target instanceof HTMLInputElement && el?.contains(e.target)) return
      const items = Array.from(
        el?.querySelectorAll<HTMLElement>(
          '[role="menuitem"]:not([disabled]), [role="group"] input:not([disabled]), [role="group"] button:not([disabled])'
        ) ?? []
      )
      if (!items.length) return
      e.preventDefault()
      const index = items.indexOf(document.activeElement as HTMLElement)
      const next = e.key === 'ArrowDown' ? (index + 1) % items.length : (index - 1 + items.length) % items.length
      items[next]?.focus()
    }
    const onFocusOut = (e: FocusEvent): void => {
      if (!el) return
      if (e.relatedTarget instanceof Node) {
        if (!el.contains(e.relatedTarget)) onClose()
        return
      }
      requestAnimationFrame(() => {
        if (el && !el.contains(document.activeElement)) onClose()
      })
    }
    const onScroll = (): void => onClose()
    window.addEventListener('mousedown', onDown, true)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('resize', onScroll)
    el?.addEventListener('focusout', onFocusOut)
    document.getElementById('main-scroll')?.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      window.removeEventListener('mousedown', onDown, true)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('resize', onScroll)
      el?.removeEventListener('focusout', onFocusOut)
      document.getElementById('main-scroll')?.removeEventListener('scroll', onScroll)
    }
  }, [onClose])

  return (
    <div
      ref={ref}
      role="menu"
      className="fixed z-[70] min-w-[15rem] max-w-[20rem] animate-fade-in max-h-[calc(100vh-16px)] overflow-y-auto overflow-x-hidden rounded-lg border border-line-strong bg-elevated py-1.5 shadow-[0_16px_40px_rgba(0,0,0,0.6)]"
      style={{ left: pos.left, top: pos.top }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {state.sections.map((section, sectionIndex) => (
        <div key={sectionIndex} className={sectionIndex > 0 ? 'mt-1.5 border-t border-line pt-1.5' : ''}>
          {section.title && (
            <div className="px-4 pb-1 pt-1.5 text-xs font-semibold uppercase tracking-wider text-ink-muted">{section.title}</div>
          )}
          {section.content && <div role="group" aria-label={section.title} className="px-4 py-1.5">{section.content}</div>}
          {section.items?.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              onClick={() => {
                onClose()
                item.onSelect()
              }}
              className={`flex w-full items-center gap-3 px-4 py-2.5 text-left text-base transition-colors duration-150 ease-out hover:bg-white/[0.06] focus:bg-white/[0.08] focus:outline-none disabled:opacity-50 ${
                item.danger ? 'text-semantic-danger' : 'text-ink-primary'
              }`}
            >
              {item.icon && <span className="flex h-5 w-5 shrink-0 items-center justify-center text-ink-muted [&>svg]:h-5 [&>svg]:w-5">{item.icon}</span>}
              <span className="truncate">{item.label}</span>
            </button>
          ))}
        </div>
      ))}
    </div>
  )
}
