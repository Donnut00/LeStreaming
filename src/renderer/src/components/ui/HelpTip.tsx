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
        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink-muted transition duration-150 ease-out hover:bg-white/[0.08] hover:text-ink-primary"
      >
        <HelpCircle className="h-5 w-5" />
      </button>
      {open && (
        <span
          role="tooltip"
          className="absolute left-1/2 top-full z-40 mt-2 w-80 -translate-x-1/2 animate-fade-in rounded-xl border border-line-strong bg-elevated p-3.5 text-sm font-normal leading-relaxed text-ink-primary shadow-[0_16px_40px_rgba(0,0,0,0.6)]"
        >
          {text}
        </span>
      )}
    </span>
  )
}
