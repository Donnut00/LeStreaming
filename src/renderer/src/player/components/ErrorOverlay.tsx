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
    <div
      onClick={(e) => e.stopPropagation()}
      className="absolute inset-0 z-40 flex items-center justify-center bg-black/80 p-6 backdrop-blur-sm"
    >
      <div className="w-full max-w-lg rounded-3xl border border-white/15 bg-[#161620] p-8 text-center text-white shadow-2xl">
        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-red-500/20 text-red-400">
          <AlertTriangle className="h-9 w-9" />
        </div>
        <h2 className="text-2xl font-bold">{playerStrings.errorTitle}</h2>
        <p className="mt-3 text-base leading-relaxed text-white/80">
          {message || playerStrings.errorDefault}
        </p>
        <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:justify-center">
          <button
            type="button"
            onClick={onRetry}
            className="flex items-center justify-center gap-2 rounded-xl bg-accent px-6 py-3.5 text-base font-bold text-white transition hover:bg-accent-hover"
          >
            <RotateCw className="h-5 w-5" />
            {playerStrings.retry}
          </button>
          <button
            type="button"
            onClick={onChooseAnother}
            className="flex items-center justify-center gap-2 rounded-xl bg-white/15 px-6 py-3.5 text-base font-semibold text-white transition hover:bg-white/25"
          >
            <ArrowLeft className="h-5 w-5" />
            {playerStrings.chooseAnotherSource}
          </button>
        </div>
      </div>
    </div>
  )
}
