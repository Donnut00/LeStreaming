import type { BadgeTone } from '../../lib/streamBadges'

const TONES: Record<BadgeTone, string> = {
  quality: 'border-white/[0.14] bg-white/[0.10] text-ink-primary font-semibold',
  hdr: 'border-white/[0.12] bg-white/[0.07] text-ink-primary font-medium',
  remux: 'border-white/[0.10] bg-white/[0.05] text-ink-muted font-medium',
  info: 'border-white/[0.08] bg-white/[0.04] text-ink-muted font-mono tabular-nums',
  ready: 'border-brand/35 bg-brand/15 text-semantic-good font-semibold',
  uncached: 'border-semantic-warn/35 bg-semantic-warn/10 text-semantic-warn font-medium',
  lang: 'border-white/[0.08] bg-white/[0.04] text-ink-muted'
}

export function Badge({
  label,
  tone = 'info',
  className = ''
}: {
  label: string
  tone?: BadgeTone
  className?: string
}): JSX.Element {
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[0.8125rem] leading-snug ${TONES[tone]} ${className}`}
    >
      {label}
    </span>
  )
}
