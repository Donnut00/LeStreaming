import type { ReactNode } from 'react'
import { AlertTriangle } from 'lucide-react'

interface Props {
  title: string
  body?: string
  action?: ReactNode
  icon?: ReactNode
  className?: string
}

export function ErrorState({ title, body, action, icon, className = '' }: Props): JSX.Element {
  return (
    <div
      role="alert"
      className={`mx-auto flex max-w-lg flex-col items-center gap-4 rounded-xl border border-semantic-danger/30 bg-panel px-8 py-10 text-center ${className}`}
    >
      <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-semantic-danger/30 bg-semantic-danger/10 text-semantic-danger">
        {icon ?? <AlertTriangle className="h-6 w-6" />}
      </div>
      <h3 className="font-display text-xl font-semibold text-ink-primary">{title}</h3>
      {body && <p className="max-w-[52ch] text-base leading-relaxed text-ink-muted">{body}</p>}
      {action && <div className="mt-1">{action}</div>}
    </div>
  )
}
