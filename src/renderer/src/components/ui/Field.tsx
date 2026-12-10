import type { ReactNode } from 'react'
import { HelpTip } from './HelpTip'

interface Props {
  label: string
  help?: string
  description?: string
  children: ReactNode
  /** Put the control on the right of the label (for toggles). */
  inline?: boolean
}

/** A labelled settings row with an optional "?" explanation. */
export function Field({ label, help, description, children, inline }: Props): JSX.Element {
  return (
    <div
      className={`rounded-2xl bg-surface p-6 ${inline ? 'flex flex-wrap items-center justify-between gap-5' : 'flex flex-col gap-4'}`}
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 text-xl font-semibold">
          {label}
          {help && <HelpTip text={help} />}
        </div>
        {description && <p className="mt-1 text-base leading-relaxed text-text-muted">{description}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  )
}

export function TextInput(
  props: React.InputHTMLAttributes<HTMLInputElement> & { className?: string }
): JSX.Element {
  const { className = '', ...rest } = props
  return (
    <input
      {...rest}
      className={`min-h-[56px] w-full rounded-xl border border-white/15 bg-bg px-4 text-lg placeholder:text-text-muted/60 focus:border-white/60 ${className}`}
    />
  )
}
