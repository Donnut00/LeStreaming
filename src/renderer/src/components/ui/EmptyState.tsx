import type { ReactNode } from 'react'

interface Props {
  icon?: ReactNode
  title: string
  body?: string
  action?: ReactNode
}

export function EmptyState({ icon, title, body, action }: Props): JSX.Element {
  return (
    <div className="mx-auto flex max-w-xl flex-col items-center gap-4 rounded-3xl border border-dashed border-white/15 bg-white/[0.02] px-8 py-14 text-center">
      {icon && <div className="text-text-muted">{icon}</div>}
      <h3 className="text-2xl font-bold">{title}</h3>
      {body && <p className="text-lg leading-relaxed text-text-muted">{body}</p>}
      {action}
    </div>
  )
}
