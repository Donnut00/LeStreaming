import type { BadgeTone } from '../../lib/streamBadges'

const TONES: Record<BadgeTone, string> = {
  quality: 'bg-white/15 text-white',
  hdr: 'bg-amber-500/20 text-amber-200',
  remux: 'bg-purple-500/20 text-purple-200',
  info: 'bg-white/10 text-text-muted',
  ready: 'bg-good/20 text-good',
  lang: 'bg-sky-500/15 text-sky-200'
}

export function Badge({ label, tone = 'info' }: { label: string; tone?: BadgeTone }): JSX.Element {
  return (
    <span className={`inline-flex items-center rounded-lg px-2.5 py-1 text-[0.9rem] font-semibold ${TONES[tone]}`}>
      {label}
    </span>
  )
}
