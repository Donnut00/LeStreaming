import { useState } from 'react'
import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react'
import { it } from '@shared/i18n/it'
import type { SubStyle, SubsMode } from '@shared/types'
import { SELECTABLE_LANGUAGES, languageName } from '../../lib/languages'
import { moveIndex } from '../../lib/watchLater'
import { useSettings } from '../../store/settingsStore'
import { useSettingSaver } from '../../hooks/useSettingSaver'
import { Field, FieldGroup } from '../../components/ui/Field'
import { Slider } from '../../components/ui/Slider'
import { SectionTitle } from './SectionTitle'

function LanguageList({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }): JSX.Element {
  const rest = SELECTABLE_LANGUAGES.filter((l) => !value.includes(l.code))
  const iconBtn =
    'flex h-11 w-11 items-center justify-center rounded-lg border border-line bg-elevated text-ink-primary transition duration-150 ease-out hover:border-line-strong hover:bg-panel-hover disabled:cursor-not-allowed disabled:opacity-35'
  return (
    <div className="flex flex-col gap-3">
      <ol className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-canvas">
        {value.map((code, i) => (
          <li key={code} className="flex items-center gap-3 px-3.5 py-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-line bg-elevated font-mono text-xs font-semibold tabular-nums text-ink-muted">
              {i + 1}
            </span>
            <span className="flex-1 text-base font-medium text-ink-primary">{languageName(code)}</span>
            <button
              type="button"
              className={iconBtn}
              disabled={i === 0}
              aria-label={`${it.settings.moveUp}: ${languageName(code)}`}
              title={it.settings.moveUp}
              onClick={() => onChange(moveIndex(value, i, i - 1))}
            >
              <ArrowUp className="h-4 w-4" />
            </button>
            <button
              type="button"
              className={iconBtn}
              disabled={i === value.length - 1}
              aria-label={`${it.settings.moveDown}: ${languageName(code)}`}
              title={it.settings.moveDown}
              onClick={() => onChange(moveIndex(value, i, i + 1))}
            >
              <ArrowDown className="h-4 w-4" />
            </button>
            <button
              type="button"
              className="flex h-11 w-11 items-center justify-center rounded-lg border border-line bg-elevated text-ink-muted transition duration-150 ease-out hover:border-[#EF4444]/40 hover:bg-[#991B1B] hover:text-[#FEF2F2]"
              aria-label={`${it.common.remove}: ${languageName(code)}`}
              title={it.common.remove}
              onClick={() => onChange(value.filter((c) => c !== code))}
            >
              <X className="h-4 w-4" />
            </button>
          </li>
        ))}
      </ol>
      {rest.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {rest.map((l) => (
            <button
              key={l.code}
              type="button"
              onClick={() => onChange([...value, l.code])}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-line bg-elevated px-3.5 text-sm font-medium text-ink-primary transition duration-150 ease-out hover:border-line-strong hover:bg-panel-hover"
            >
              <Plus className="h-4 w-4 text-ink-muted" /> {l.name}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function hexToRgba(hex: string, alpha: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex)
  if (!m) return `rgba(0,0,0,${alpha})`
  const n = parseInt(m[1], 16)
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`
}

function SubPreview({ style }: { style: SubStyle }): JSX.Element {
  return (
    <div className="relative h-52 overflow-hidden rounded-lg border border-line bg-gradient-to-b from-[#1A1A1E] via-[#121215] to-[#0A0A0B]">
      <div className="absolute inset-x-0 flex justify-center px-6" style={{ bottom: `${Math.max(2, 100 - style.posPercent)}%` }}>
        <span
          className="rounded-md px-3 py-1 text-center font-semibold"
          style={{
            fontSize: `${1.2 * style.scale}rem`,
            color: hexToRgba(style.color, style.opacity),
            backgroundColor: hexToRgba(style.backColor, style.backOpacity),
            textShadow: '0 1px 3px rgba(0,0,0,0.85)'
          }}
        >
          {it.settings.subPreview}
        </span>
      </div>
    </div>
  )
}

export function LanguagesSection(): JSX.Element {
  const settings = useSettings((s) => s.settings)
  const save = useSettingSaver()
  const [draft, setDraft] = useState<SubStyle | null>(null)
  const style = draft ?? settings.subStyle
  const commit = (patch: Partial<SubStyle>): void => {
    const next = { ...style, ...patch }
    setDraft(next)
    void save({ subStyle: next }, true).then((ok) => {
      if (!ok) setDraft(null)
    })
  }
  const modes: Array<{ id: SubsMode; label: string }> = [
    { id: 'auto', label: it.settings.subsModeAuto },
    { id: 'always', label: it.settings.subsModeAlways },
    { id: 'off', label: it.settings.subsModeOff }
  ]

  return (
    <div className="flex flex-col gap-6">
      <SectionTitle title={it.settings.languages} />
      <FieldGroup>
        <Field grouped label={it.settings.audioLangs} description={it.settings.audioLangsHelp}>
          <LanguageList value={settings.preferredAudio} onChange={(v) => void save({ preferredAudio: v })} />
        </Field>
        <Field grouped label={it.settings.subLangs} description={it.settings.subLangsHelp}>
          <LanguageList value={settings.preferredSubs} onChange={(v) => void save({ preferredSubs: v })} />
        </Field>
        <Field inline grouped label={it.settings.subsMode} description={it.settings.subsModeHelp}>
          <div className="inline-flex flex-wrap gap-1 rounded-lg border border-line bg-canvas p-1">
            {modes.map((m) => {
              const active = settings.subsMode === m.id
              return (
                <button
                  key={m.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => void save({ subsMode: m.id })}
                  className={`min-h-[44px] rounded-md border px-3.5 py-1.5 text-sm font-medium transition duration-150 ease-out ${
                    active
                      ? 'border-line-strong bg-elevated text-ink-primary'
                      : 'border-transparent text-ink-muted hover:text-ink-primary'
                  }`}
                >
                  {m.label}
                </button>
              )
            })}
          </div>
        </Field>
        <Field grouped label={it.settings.subStyle} description={it.settings.subStyleHelp}>
          <div className="flex flex-col gap-5">
            <SubPreview style={style} />
            <div className="grid gap-5 md:grid-cols-2">
              <div>
                <div className="mb-1.5 text-sm font-medium text-ink-muted">{it.settings.subScale}</div>
                <Slider
                  label={it.settings.subScale}
                  min={0.6}
                  max={2.5}
                  step={0.1}
                  value={style.scale}
                  format={(v) => `${Math.round(v * 100)}%`}
                  onChange={(v) => commit({ scale: v })}
                />
              </div>
              <div>
                <div className="mb-1.5 text-sm font-medium text-ink-muted">{it.settings.subPos}</div>
                <Slider
                  label={it.settings.subPos}
                  min={50}
                  max={100}
                  step={1}
                  value={style.posPercent}
                  format={(v) => `${v}%`}
                  onChange={(v) => commit({ posPercent: v })}
                />
              </div>
              <div>
                <div className="mb-1.5 text-sm font-medium text-ink-muted">{it.settings.subColor}</div>
                <input
                  type="color"
                  aria-label={it.settings.subColor}
                  value={style.color}
                  onChange={(e) => commit({ color: e.target.value })}
                  className="h-11 w-24 cursor-pointer rounded-lg border border-line-strong bg-canvas p-1"
                />
              </div>
              <div>
                <div className="mb-1.5 text-sm font-medium text-ink-muted">{it.settings.subBack}</div>
                <input
                  type="color"
                  aria-label={it.settings.subBack}
                  value={style.backColor}
                  onChange={(e) => commit({ backColor: e.target.value })}
                  className="h-11 w-24 cursor-pointer rounded-lg border border-line-strong bg-canvas p-1"
                />
              </div>
              <div className="md:col-span-2">
                <div className="mb-1.5 text-sm font-medium text-ink-muted">{it.settings.subBackOpacity}</div>
                <Slider
                  label={it.settings.subBackOpacity}
                  min={0}
                  max={1}
                  step={0.05}
                  value={style.backOpacity}
                  format={(v) => `${Math.round(v * 100)}%`}
                  onChange={(v) => commit({ backOpacity: v })}
                />
              </div>
            </div>
          </div>
        </Field>
        <Field inline grouped label={it.settings.subDelay} description={it.settings.subDelayHelp}>
          <Slider
            label={it.settings.subDelay}
            min={-10}
            max={10}
            step={0.5}
            value={settings.defaultSubDelay}
            format={(v) => `${v > 0 ? '+' : ''}${String(v).replace('.', ',')} s`}
            onChange={(v) => void save({ defaultSubDelay: v }, true)}
          />
        </Field>
      </FieldGroup>
    </div>
  )
}
