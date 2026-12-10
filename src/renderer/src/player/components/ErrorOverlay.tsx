import { AlertTriangle, ArrowLeft, RotateCw } from 'lucide-react'
import { playerStrings } from '../strings'

interface ErrorOverlayProps {
  message?: string
  onRetry: () => void
  onChooseAnother: () => void
}

export function ErrorOverlay({
  message,
  onRetry,
  onChooseAnother
}: ErrorOverlayProps): JSX.Element {
  return (
    <div className="absolute inset-0 z-40 grid place-items-center bg-black/[.68] p-[16px]" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <section id="player-error" role="alertdialog" aria-modal="true" aria-labelledby="player-error-title" aria-describedby="player-error-detail" className="w-full max-w-[440px] rounded-xl border border-[var(--border-strong)] bg-surface p-[24px]">
        <div className="flex items-center gap-[8px]">
          <AlertTriangle className="size-[24px] shrink-0 text-[var(--state-danger)]" aria-hidden="true" />
          <h2 id="player-error-title" className="text-[max(22px,1em)] font-semibold">{playerStrings.errorTitle}</h2>
        </div>
        <p id="player-error-detail" className="mt-[8px] break-words text-[var(--text-muted)]">{message || playerStrings.errorDefault}</p>
        <div className="mt-[20px] flex flex-wrap gap-[8px]">
          <button type="button" className="player-button player-primary" onClick={onRetry}><RotateCw aria-hidden="true" />{playerStrings.retry}</button>
          <button type="button" className="player-button player-secondary" onClick={onChooseAnother}><ArrowLeft aria-hidden="true" />{playerStrings.chooseAnotherSource}</button>
        </div>
      </section>
    </div>
  )
}
