import { useEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { it } from '@shared/i18n/it'

interface Props {
  open: boolean
  title: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  wide?: boolean
  /** Hide the "X" and ignore Esc/backdrop (e.g. while an action is running). */
  locked?: boolean
}

export function Modal({ open, title, onClose, children, footer, wide, locked }: Props): JSX.Element | null {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const prev = document.activeElement as HTMLElement | null
    ref.current?.focus()
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !locked) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      prev?.focus?.()
    }
  }, [open, locked, onClose])

  if (!open) return null
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-6 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !locked) onClose()
      }}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className={`max-h-[90vh] w-full animate-fade-in overflow-y-auto rounded-3xl border border-white/10 bg-surface p-8 shadow-2xl outline-none ${wide ? 'max-w-4xl' : 'max-w-xl'}`}
      >
        <div className="mb-5 flex items-start justify-between gap-4">
          <h2 className="text-2xl font-bold">{title}</h2>
          {!locked && (
            <button
              type="button"
              onClick={onClose}
              aria-label={it.common.close}
              className="rounded-full p-2 text-text-muted hover:bg-white/10 hover:text-white"
            >
              <X className="h-7 w-7" />
            </button>
          )}
        </div>
        <div className="text-lg">{children}</div>
        {footer && <div className="mt-7 flex flex-wrap justify-end gap-3">{footer}</div>}
      </div>
    </div>
  )
}
