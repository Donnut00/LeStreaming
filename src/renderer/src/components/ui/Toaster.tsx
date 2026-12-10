import { CheckCircle2, Info, XCircle } from 'lucide-react'
import { useToasts } from '../../store/toastStore'

const ICONS = { success: CheckCircle2, error: XCircle, info: Info }
const TONES = {
  success: 'border-semantic-good/45 text-semantic-good',
  error: 'border-semantic-danger/50 text-semantic-danger',
  info: 'border-line-strong text-ink-muted'
}

export function Toaster(): JSX.Element {
  const { toasts, dismiss } = useToasts()
  return (
    <div
      className="pointer-events-none fixed bottom-6 right-6 z-[60] flex w-[24rem] max-w-[90vw] flex-col gap-2.5"
      aria-live="polite"
    >
      {toasts.map((t) => {
        const Icon = ICONS[t.kind]
        return (
          <button
            key={t.id}
            type="button"
            onClick={() => dismiss(t.id)}
            className={`pointer-events-auto flex animate-fade-in items-start gap-3 rounded-xl border bg-elevated px-4 py-3.5 text-left text-base shadow-[0_16px_40px_rgba(0,0,0,0.6)] ${TONES[t.kind]}`}
          >
            <Icon className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <span className="text-ink-primary">{t.message}</span>
          </button>
        )
      })}
    </div>
  )
}
