import { it } from '@shared/i18n/it'
import type { MaxQuality } from '@shared/types'
import { useSettings } from '../../store/settingsStore'
import { useSettingSaver } from '../../hooks/useSettingSaver'
import { Field, FieldGroup } from '../../components/ui/Field'
import { Slider } from '../../components/ui/Slider'
import { Toggle } from '../../components/ui/Toggle'
import { SectionTitle } from './SectionTitle'

const QUALITIES: Array<{ id: MaxQuality; label: string }> = [
  { id: '2160p', label: '4K (la migliore)' },
  { id: '1080p', label: 'Full HD' },
  { id: '720p', label: 'HD (internet lento)' }
]

export function PlaybackSection(): JSX.Element {
  const player = useSettings((s) => s.settings.player)
  const save = useSettingSaver()
  return (
    <div className="flex flex-col gap-6">
      <SectionTitle title={it.settings.playback} />
      <FieldGroup>
        <Field inline grouped label={it.settings.hdr} description={it.settings.hdrHelp}>
          <Toggle
            label={it.settings.hdr}
            checked={player.hdr}
            onChange={(v) => void save({ player: { hdr: v } })}
          />
        </Field>
        <Field grouped label={it.settings.maxQuality} description={it.settings.maxQualityHelp}>
          <div className="inline-flex flex-wrap gap-1 self-start rounded-lg border border-line bg-canvas p-1">
            {QUALITIES.map((q) => {
              const active = player.maxQuality === q.id
              return (
                <button
                  key={q.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => void save({ player: { maxQuality: q.id } })}
                  className={`min-h-[44px] rounded-md border px-4 py-1.5 text-sm font-medium transition duration-150 ease-out ${
                    active
                      ? 'border-line-strong bg-elevated text-ink-primary'
                      : 'border-transparent text-ink-muted hover:text-ink-primary'
                  }`}
                >
                  {q.label}
                </button>
              )
            })}
          </div>
        </Field>
        <Field inline grouped label={it.settings.volume} description={it.settings.volumeHelp}>
          <Slider
            label={it.settings.volume}
            min={0}
            max={100}
            step={5}
            value={player.volume}
            format={(v) => `${v}%`}
            onChange={(v) => void save({ player: { volume: v } }, true)}
          />
        </Field>
        <Field inline grouped label={it.settings.autoplayNext} description={it.settings.autoplayNextHelp}>
          <Toggle
            label={it.settings.autoplayNext}
            checked={player.autoplayNext}
            onChange={(v) => void save({ player: { autoplayNext: v } })}
          />
        </Field>
      </FieldGroup>
    </div>
  )
}
