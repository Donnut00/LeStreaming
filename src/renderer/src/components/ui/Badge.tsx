import type { BadgeTone } from '../../lib/streamBadges'

const TONES: Record<BadgeTone, string> = {
  quality: 'border-white/[0.14] bg-white/[0.10] text-ink-primary font-semibold',
  hdr: 'border-white/[0.12] bg-white/[0.07] text-ink-primary font-medium',
  remux: 'border-white/[0.10] bg-white/[0.05] text-ink-muted font-medium',
  info: 'border-white/[0.08] bg-white/[0.04] text-ink-muted font-mono tabular-nums',
  ready: 'border-brand/35 bg-brand/15 text-semantic-good font-semibold',
  uncached: 'border-semantic-warn/35 bg-semantic-warn/10 text-semantic-warn font-medium',
  lang: 'border-white/[0.08] bg-white/[0.04] text-ink-muted',
  previous: 'border-brand/50 bg-brand/20 text-semantic-good font-semibold',
  'comp-best': 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300 font-semibold',
  'comp-good': 'border-sky-400/35 bg-sky-400/15 text-sky-300 font-medium',
  'comp-mid': 'border-amber-400/35 bg-amber-400/15 text-amber-300 font-medium',
  'comp-low': 'border-rose-400/35 bg-rose-400/15 text-rose-300 font-medium',
  sub: 'border-indigo-400/35 bg-indigo-400/15 text-indigo-300 font-medium'
}

export function Badge({
  label,
  tone = 'info',
  className = '',
  title
}: {
  label: string
  tone?: BadgeTone
  className?: string
  title?: string
}): JSX.Element {
  return (
    <span
      title={title}
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[0.8125rem] leading-snug ${TONES[tone]} ${className}`}
    >
      {label}
    </span>
  )
}
