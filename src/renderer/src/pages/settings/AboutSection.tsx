import { it } from '@shared/i18n/it'
import { APP_VERSION } from '../../lib/version'
import { Field, FieldGroup } from '../../components/ui/Field'
import { SectionTitle } from './SectionTitle'

export function AboutSection(): JSX.Element {
  return (
    <div className="flex flex-col gap-6">
      <SectionTitle title={it.about.title} intro={it.about.body} />
      <FieldGroup>
        <Field inline grouped label={it.about.version}>
          <span className="font-mono text-base font-semibold tabular-nums text-ink-primary">
            {APP_VERSION}
          </span>
        </Field>
      </FieldGroup>
    </div>
  )
}
