import { it } from '@shared/i18n/it'
import { SectionTitle } from './SectionTitle'

export function OpenSubtitlesPage(): JSX.Element {
  return (
    <div className="flex flex-col gap-6">
      <SectionTitle back title={it.opensubs.title} />
      <div className="rounded-xl border border-line bg-panel px-5 py-4 text-base leading-relaxed text-ink-muted">
        {it.opensubs.body}
      </div>
    </div>
  )
}
