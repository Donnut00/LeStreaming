import type { ReactNode } from 'react'
import { HelpTip } from './HelpTip'

interface Props {
  label: string
  help?: string
  description?: string
  children: ReactNode
  /** Put the control on the right of the label (for toggles). */
  inline?: boolean
  /** Render as a flat row inside a grouped FieldGroup without outer card chrome. */
  grouped?: boolean
}

export function FieldGroup({ children, className = '' }: { children: ReactNode; className?: string }): JSX.Element {
  return (
    <div className={`divide-y divide-line overflow-hidden rounded-xl border border-line bg-panel ${className}`}>
      {children}
    </div>
  )
}

/** A labelled settings row with an optional "?" explanation. */
export function Field({ label, help, description, children, inline, grouped }: Props): JSX.Element {
  const shell = grouped ? 'px-5 py-4' : 'rounded-xl border border-line bg-panel px-5 py-4'
  return (
    <div
      className={`${shell} ${
        inline ? 'flex flex-wrap items-center justify-between gap-4' : 'flex flex-col gap-3'
      }`}
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 text-lg font-semibold text-ink-primary">
          {label}
          {help && <HelpTip text={help} />}
        </div>
        {description && (
          <p className="mt-1 max-w-[65ch] text-base leading-relaxed text-ink-muted">{description}</p>
        )}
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
      className={`min-h-[44px] w-full rounded-lg border border-line-strong bg-canvas px-3.5 text-base text-ink-primary placeholder:text-ink-subtle transition duration-150 ease-out focus:border-ink-primary focus:outline-none ${className}`}
    />
  )
}
