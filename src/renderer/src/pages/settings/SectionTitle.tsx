import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { it } from '@shared/i18n/it'

export function SectionTitle({ title, intro, back }: { title: string; intro?: ReactNode; back?: boolean }): JSX.Element {
  return (
    <div className="mb-6">
      {back && (
        <Link
          to="/settings/addons"
          className="mb-3 inline-flex min-h-[44px] items-center gap-2 rounded-lg pr-3 text-sm font-medium text-ink-muted transition duration-150 ease-out hover:text-ink-primary"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> {it.addons.back}
        </Link>
      )}
      <h2 className="font-display text-2xl font-semibold tracking-tight text-ink-primary">{title}</h2>
      {intro && <p className="mt-1.5 max-w-[65ch] text-base leading-relaxed text-ink-muted">{intro}</p>}
    </div>
  )
}
