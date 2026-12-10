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
          className="mb-3 inline-flex items-center gap-2 rounded-lg py-1 text-lg font-semibold text-text-muted hover:text-white"
        >
          <ArrowLeft className="h-5 w-5" /> {it.addons.back}
        </Link>
      )}
      <h2 className="text-3xl font-bold">{title}</h2>
      {intro && <p className="mt-2 text-lg leading-relaxed text-text-muted">{intro}</p>}
    </div>
  )
}
