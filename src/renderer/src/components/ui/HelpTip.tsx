import { useEffect, useRef, useState } from 'react'
import { HelpCircle } from 'lucide-react'
import { it } from '@shared/i18n/it'

/** "?" icon that opens a plain-language explanation (click, hover or focus). */
export function HelpTip({ text }: { text: string }): JSX.Element {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent): void => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    const esc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', esc)
    }
  }, [open])

  return (
    <span
      ref={ref}
      className="relative inline-flex align-middle"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        aria-label={it.help.label}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="rounded-full p-1 text-text-muted hover:text-white"
      >
        <HelpCircle className="h-6 w-6" />
      </button>
      {open && (
        <span
          role="tooltip"
          className="absolute left-1/2 top-full z-40 mt-2 w-80 -translate-x-1/2 animate-fade-in rounded-2xl border border-white/15 bg-surface-2 p-4 text-base font-normal leading-relaxed text-text-primary shadow-2xl"
        >
          {text}
        </span>
      )}
    </span>
  )
}
