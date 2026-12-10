import { it } from '@shared/i18n/it'
import { SectionTitle } from './SectionTitle'

export function OpenSubtitlesPage(): JSX.Element {
  return (
    <div>
      <SectionTitle back title={it.opensubs.title} />
      <div className="rounded-2xl bg-surface p-6 text-lg leading-relaxed">{it.opensubs.body}</div>
    </div>
  )
}
