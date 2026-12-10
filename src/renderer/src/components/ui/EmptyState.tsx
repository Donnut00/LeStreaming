import type { ReactNode } from 'react'

interface Props {
  icon?: ReactNode
  title: string
  body?: string
  action?: ReactNode
  className?: string
}

export function EmptyState({ icon, title, body, action, className = '' }: Props): JSX.Element {
  return (
    <div
      className={`mx-auto flex max-w-lg flex-col items-center gap-4 rounded-xl border border-line bg-panel px-8 py-12 text-center ${className}`}
    >
      {icon && (
        <div className="flex h-14 w-14 items-center justify-center rounded-xl border border-line bg-elevated text-ink-muted">
          {icon}
        </div>
      )}
      <h3 className="font-display text-xl font-semibold text-ink-primary">{title}</h3>
      {body && <p className="max-w-[52ch] text-base leading-relaxed text-ink-muted">{body}</p>}
      {action && <div className="mt-1">{action}</div>}
    </div>
  )
}
