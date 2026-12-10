import { it } from '@shared/i18n/it'
import { TmdbKeyForm } from '../../components/forms/TmdbKeyForm'
import { SectionTitle } from './SectionTitle'

export function TmdbPage(): JSX.Element {
  return (
    <div className="flex flex-col gap-6">
      <SectionTitle back title={it.tmdb.title} intro={it.tmdb.intro} />
      <TmdbKeyForm />
    </div>
  )
}
