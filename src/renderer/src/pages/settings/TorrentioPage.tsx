import { useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { it } from '@shared/i18n/it'
import type { TorrentioConfig } from '@shared/types'
import { api, errorMessage } from '../../lib/api'
import { parseLimitInput, parseSize, validateAndBuildSize } from '../../lib/torrentioForm'
import { useSettings } from '../../store/settingsStore'
import { toast } from '../../store/toastStore'
import { Button } from '../../components/ui/Button'
import { Field, TextInput } from '../../components/ui/Field'
import { SectionTitle } from './SectionTitle'
import {
  TORRENTIO_DEBRID_OPTIONS,
  TORRENTIO_LANGUAGES,
  TORRENTIO_PROVIDERS,
  TORRENTIO_QUALITY_FILTER,
  TORRENTIO_SORT,
  type Option
} from '@shared/torrentioOptions'

function CheckGroup({ options, value, onChange, cols = 'md:grid-cols-2' }: { options: Option[]; value: string[]; onChange: (v: string[]) => void; cols?: string }): JSX.Element {
  const toggle = (v: string): void => onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v])
  return (
    <div className={`grid gap-2 ${cols}`}>
      {options.map((o) => (
        <label key={o.value} className="flex min-h-[48px] cursor-pointer items-center gap-3 rounded-xl bg-white/5 px-4 py-2 text-lg hover:bg-white/10">
          <input type="checkbox" className="h-6 w-6 shrink-0" checked={value.includes(o.value)} onChange={() => toggle(o.value)} />
          {o.label}
        </label>
      ))}
    </div>
  )
}

export function TorrentioPage(): JSX.Element {
  const current = useSettings((s) => s.settings.torrentio)
  const reload = useSettings((s) => s.load)
  const [cfg, setCfg] = useState<TorrentioConfig>(current)
  const [size, setSize] = useState(() => parseSize(current.sizefilter))
  const [sizeError, setSizeError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const set = (patch: Partial<TorrentioConfig>): void => setCfg((c) => ({ ...c, ...patch }))

  const save = async (): Promise<void> => {
    const checked = validateAndBuildSize(size.movie, size.series)
    if (!checked.ok) {
      setSizeError(checked.error)
      return
    }
    setSizeError(null)
    setBusy(true)
    try {
      await api().addonsSaveTorrentioConfig({ ...cfg, sizefilter: checked.value })
      await reload()
      const fresh = useSettings.getState().settings.torrentio
      setCfg(fresh)
      setSize(parseSize(fresh.sizefilter))
      toast.success(it.torrentio.saved)
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  const openOfficial = async (): Promise<void> => {
    setBusy(true)
    try {
      const r = await api().addonsOpenTorrentioConfigurator()
      if (r) {
        await reload()
        const fresh = useSettings.getState().settings.torrentio
        setCfg(fresh)
        setSize(parseSize(fresh.sizefilter))
        setSizeError(null)
        toast.success(it.torrentio.officialDone)
      }
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <SectionTitle back title={it.torrentio.title} intro={it.torrentio.intro} />

      <Field label={it.torrentio.providers} help={it.torrentio.providersHelp}>
        <CheckGroup options={TORRENTIO_PROVIDERS} value={cfg.providers} onChange={(v) => set({ providers: v })} cols="md:grid-cols-2" />
      </Field>

      <Field label={it.torrentio.sort} help={it.torrentio.sortHelp}>
        <div className="flex flex-col gap-2" role="radiogroup" aria-label={it.torrentio.sort}>
          {TORRENTIO_SORT.map((o) => (
            <label key={o.value} className="flex min-h-[56px] cursor-pointer items-center gap-4 rounded-xl bg-white/5 px-4 py-2 hover:bg-white/10">
              <input type="radio" name="torrentio-sort" className="h-6 w-6" checked={cfg.sort === o.value} onChange={() => set({ sort: o.value as TorrentioConfig['sort'] })} />
              <span>
                <span className="block text-lg font-semibold">{o.label}</span>
                <span className="block text-base text-text-muted">{o.help}</span>
              </span>
            </label>
          ))}
        </div>
      </Field>

      <Field label={it.torrentio.languages} help={it.torrentio.languagesHelp} description={it.torrentio.languagesHelp}>
        <CheckGroup options={TORRENTIO_LANGUAGES} value={cfg.languages} onChange={(v) => set({ languages: v })} cols="md:grid-cols-2 xl:grid-cols-3" />
      </Field>

      <Field label={it.torrentio.exclude} help={it.torrentio.excludeHelp} description={it.torrentio.excludeHelp}>
        <CheckGroup options={TORRENTIO_QUALITY_FILTER} value={cfg.qualityfilter} onChange={(v) => set({ qualityfilter: v })} />
      </Field>

      <Field label={it.torrentio.limit} help={it.torrentio.limitHelp} description={it.torrentio.limitHelp}>
        <div className="w-48">
          <TextInput
            type="number"
            min={0}
            inputMode="numeric"
            placeholder={it.torrentio.limitPlaceholder}
            aria-label={it.torrentio.limit}
            value={cfg.limit ?? ''}
            onChange={(e) => set({ limit: parseLimitInput(e.target.value) })}
          />
        </div>
      </Field>

      <Field label={`${it.torrentio.sizeMovie} / ${it.torrentio.sizeSeries}`} help={it.torrentio.sizeHelp} description={it.torrentio.sizeHelp}>
        <div className="flex flex-wrap gap-5">
          <label className="flex flex-col gap-1 text-base font-semibold">
            {it.torrentio.sizeMovie}
            <TextInput
              className="w-44"
              inputMode="decimal"
              value={size.movie}
              onChange={(e) => {
                setSizeError(null)
                setSize((s) => ({ ...s, movie: e.target.value }))
              }}
            />
          </label>
          <label className="flex flex-col gap-1 text-base font-semibold">
            {it.torrentio.sizeSeries}
            <TextInput
              className="w-44"
              inputMode="decimal"
              value={size.series}
              onChange={(e) => {
                setSizeError(null)
                setSize((s) => ({ ...s, series: e.target.value }))
              }}
            />
          </label>
        </div>
        {(Boolean(size.movie.trim()) !== Boolean(size.series.trim())) && (
          <p className="mt-2 text-sm text-text-muted">{it.torrentio.sizeSingleNote}</p>
        )}
        {sizeError && (
          <p className="mt-2 text-base font-semibold text-red-300" role="alert">{sizeError}</p>
        )}
      </Field>

      <Field label={it.torrentio.debridOpts} help={it.torrentio.debridOptsHelp} description={it.torrentio.debridOptsHelp}>
        <CheckGroup options={TORRENTIO_DEBRID_OPTIONS} value={cfg.debridoptions} onChange={(v) => set({ debridoptions: v })} cols="" />
      </Field>

      <div className="sticky bottom-0 -mx-2 flex flex-wrap items-center gap-4 rounded-2xl border border-white/10 bg-surface-2 p-4 shadow-2xl">
        <Button size="lg" variant="primary" loading={busy} onClick={() => void save()}>{it.torrentio.save}</Button>
        <Button size="lg" disabled={busy} icon={<ExternalLink className="h-5 w-5" />} onClick={() => void openOfficial()}>{it.torrentio.official}</Button>
        <span className="text-base text-text-muted">{it.torrentio.officialHelp}</span>
      </div>
    </div>
  )
}
