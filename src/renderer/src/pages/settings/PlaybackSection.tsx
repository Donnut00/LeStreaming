import { it } from '@shared/i18n/it'
import type { MaxQuality } from '@shared/types'
import { useSettings } from '../../store/settingsStore'
import { useSettingSaver } from '../../hooks/useSettingSaver'
import { Field } from '../../components/ui/Field'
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
    <div className="flex flex-col gap-5">
      <SectionTitle title={it.settings.playback} />
      <Field inline label={it.settings.hdr} help={it.settings.hdrHelp} description={it.settings.hdrHelp}>
        <Toggle label={it.settings.hdr} checked={player.hdr} onChange={(v) => void save({ player: { hdr: v } })} />
      </Field>
      <Field label={it.settings.maxQuality} help={it.settings.maxQualityHelp}>
        <div className="flex flex-wrap gap-3">
          {QUALITIES.map((q) => (
            <button
              key={q.id}
              type="button"
              aria-pressed={player.maxQuality === q.id}
              onClick={() => void save({ player: { maxQuality: q.id } })}
              className={`min-h-[56px] rounded-xl px-6 py-3 text-lg font-semibold transition ${
                player.maxQuality === q.id ? 'bg-white text-black' : 'bg-white/10 hover:bg-white/20'
              }`}
            >
              {q.label}
            </button>
          ))}
        </div>
      </Field>
      <Field label={it.settings.volume} help={it.settings.volumeHelp}>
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
      <Field inline label={it.settings.autoplayNext} help={it.settings.autoplayNextHelp} description={it.settings.autoplayNextHelp}>
        <Toggle label={it.settings.autoplayNext} checked={player.autoplayNext} onChange={(v) => void save({ player: { autoplayNext: v } })} />
      </Field>
    </div>
  )
}
