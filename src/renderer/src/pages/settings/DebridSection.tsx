import { it } from '@shared/i18n/it'
import { DebridKeyForm } from '../../components/forms/DebridKeyForm'
import { SectionTitle } from './SectionTitle'

export function DebridSection(): JSX.Element {
  return (
    <div className="flex flex-col gap-6">
      <SectionTitle title={it.debrid.title} intro={it.debrid.intro} />
      <DebridKeyForm />
    </div>
  )
}
