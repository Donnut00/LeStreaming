import { it } from '@shared/i18n/it'
import type { TextSize } from '@shared/types'
import { useSettings } from '../../store/settingsStore'
import { useSettingSaver } from '../../hooks/useSettingSaver'
import { Field } from '../../components/ui/Field'
import { Toggle } from '../../components/ui/Toggle'
import { Button } from '../../components/ui/Button'
import { toast } from '../../store/toastStore'
import { SectionTitle } from './SectionTitle'

const SIZES: Array<{ id: TextSize; label: string; sample: string }> = [
  { id: 'normal', label: it.settings.textNormal, sample: 'text-base' },
  { id: 'large', label: it.settings.textLarge, sample: 'text-xl' },
  { id: 'xlarge', label: it.settings.textXLarge, sample: 'text-2xl' }
]

export function GeneralSection(): JSX.Element {
  const settings = useSettings((s) => s.settings)
  const save = useSettingSaver()
  return (
    <div className="flex flex-col gap-5">
      <SectionTitle title={it.settings.general} />
      <Field label={it.settings.textSize} help={it.settings.textSizeHelp}>
        <div className="flex flex-wrap gap-3">
          {SIZES.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-pressed={settings.ui.textSize === s.id}
              onClick={() => void save({ ui: { textSize: s.id } })}
              className={`min-h-[56px] rounded-xl px-6 py-3 font-semibold transition ${s.sample} ${
                settings.ui.textSize === s.id ? 'bg-white text-black' : 'bg-white/10 hover:bg-white/20'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </Field>
      <Field inline label={it.settings.tutorials} help={it.settings.tutorialsHelp}>
        <Toggle
          label={it.settings.tutorials}
          checked={settings.tutorials.enabled}
          onChange={(v) => void save({ tutorials: { enabled: v } })}
        />
      </Field>
      <Field inline label={it.settings.tutorialsReset} description={it.settings.tutorialsHelp}>
        <Button
          onClick={async () => {
            // Deep-merge cannot delete keys, so flip every seen flag to false.
            const reset = Object.fromEntries(Object.keys(settings.tutorials.seen).map((k) => [k, false]))
            await save({ tutorials: { enabled: true, seen: reset } }, true)
            toast.success(it.settings.tutorialsResetDone)
          }}
        >
          {it.settings.tutorialsReset}
        </Button>
      </Field>
    </div>
  )
}
