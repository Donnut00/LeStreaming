import { useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { it } from '@shared/i18n/it'
import { useFocusTrap } from '../../lib/focusTrap'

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

  useFocusTrap(ref, open, locked ? undefined : onClose)

  if (!open) return null
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-6"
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
        className={`max-h-[90vh] w-full animate-fade-in overflow-y-auto rounded-xl border border-line-strong bg-panel p-6 shadow-[0_24px_64px_rgba(0,0,0,0.75)] outline-none md:p-7 ${
          wide ? 'max-w-4xl' : 'max-w-xl'
        }`}
      >
        <div className="mb-5 flex items-center justify-between gap-4">
          <h2 className="font-display text-2xl font-bold text-ink-primary">{title}</h2>
          {!locked && (
            <button
              type="button"
              onClick={onClose}
              aria-label={it.common.close}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-ink-muted transition duration-150 ease-out hover:bg-white/[0.08] hover:text-ink-primary"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>
        <div className="text-base text-ink-primary">{children}</div>
        {footer && <div className="mt-6 flex flex-wrap justify-end gap-3 border-t border-line pt-5">{footer}</div>}
      </div>
    </div>
  )
}
