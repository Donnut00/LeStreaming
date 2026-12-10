import type { ReactNode } from 'react'

export function ControlTip({
  label,
  align,
  children
}: {
  label: string
  align?: 'start' | 'end'
  children: ReactNode
}): JSX.Element {
  return (
    <span className="player-tip-anchor" data-align={align}>
      {children}
      <span className="player-tip" aria-hidden="true">{label}</span>
    </span>
  )
}
