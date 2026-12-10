import { CheckCircle2, Info, XCircle } from 'lucide-react'
import { useToasts } from '../../store/toastStore'

const ICONS = { success: CheckCircle2, error: XCircle, info: Info }
const TONES = {
  success: 'border-good/50 text-good',
  error: 'border-red-500/60 text-red-300',
  info: 'border-white/20 text-text-primary'
}

export function Toaster(): JSX.Element {
  const { toasts, dismiss } = useToasts()
  return (
    <div className="pointer-events-none fixed bottom-6 right-6 z-[60] flex w-[26rem] max-w-[90vw] flex-col gap-3" aria-live="polite">
      {toasts.map((t) => {
        const Icon = ICONS[t.kind]
        return (
          <button
            key={t.id}
            type="button"
            onClick={() => dismiss(t.id)}
            className={`pointer-events-auto flex animate-fade-in items-start gap-3 rounded-2xl border bg-surface-2 px-5 py-4 text-left text-lg shadow-2xl ${TONES[t.kind]}`}
          >
            <Icon className="mt-0.5 h-6 w-6 shrink-0" />
            <span className="text-text-primary">{t.message}</span>
          </button>
        )
      })}
    </div>
  )
}
