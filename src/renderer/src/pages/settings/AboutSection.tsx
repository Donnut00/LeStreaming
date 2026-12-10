import { it } from '@shared/i18n/it'
import { APP_VERSION } from '../../lib/version'
import { SectionTitle } from './SectionTitle'

export function AboutSection(): JSX.Element {
  return (
    <div>
      <SectionTitle title={it.about.title} intro={it.about.body} />
      <div className="rounded-2xl bg-surface p-6 text-xl">
        {it.about.version}: <strong>{APP_VERSION}</strong>
      </div>
    </div>
  )
}
