import { useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { it } from '@shared/i18n/it'
import type { TorrentioConfig } from '@shared/types'
import { api, errorMessage } from '../../lib/api'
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
} from './torrentioOptionsFallback' // MERGE: switch to shared/torrentioOptions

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

/** "15GB,4GB" -> {movie:'15', series:'4'} */
function parseSize(s: string | undefined): { movie: string; series: string } {
  if (!s) return { movie: '', series: '' }
  const parts = s.split(',').map((p) => p.replace(/gb/i, '').trim())
  return { movie: parts[0] ?? '', series: parts[parts.length - 1] ?? '' }
}
function buildSize(movie: string, series: string): string | undefined {
  const m = movie.trim().replace(',', '.')
  const s = series.trim().replace(',', '.')
  if (!m && !s) return undefined
  return `${m || s}GB,${s || m}GB`
}

export function TorrentioPage(): JSX.Element {
  const current = useSettings((s) => s.settings.torrentio)
  const reload = useSettings((s) => s.load)
  const [cfg, setCfg] = useState<TorrentioConfig>(current)
  const [size, setSize] = useState(() => parseSize(current.sizefilter))
  const [busy, setBusy] = useState(false)
  const set = (patch: Partial<TorrentioConfig>): void => setCfg((c) => ({ ...c, ...patch }))

  const save = async (): Promise<void> => {
    setBusy(true)
    try {
      await api().addonsSaveTorrentioConfig({ ...cfg, sizefilter: buildSize(size.movie, size.series) })
      await reload()
      toast.success(it.torrentio.saved)
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  const openOfficial = async (): Promise<void> => {
    try {
      const r = await api().addonsOpenTorrentioConfigurator()
      if (r) toast.success(it.torrentio.officialDone)
    } catch (e) {
      toast.error(errorMessage(e))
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
        <div className="w-40">
          <TextInput
            type="number"
            min={1}
            inputMode="numeric"
            aria-label={it.torrentio.limit}
            value={cfg.limit ?? ''}
            onChange={(e) => set({ limit: e.target.value ? Math.max(1, Math.floor(Number(e.target.value))) : undefined })}
          />
        </div>
      </Field>

      <Field label={`${it.torrentio.sizeMovie} / ${it.torrentio.sizeSeries}`} help={it.torrentio.sizeHelp} description={it.torrentio.sizeHelp}>
        <div className="flex flex-wrap gap-5">
          <label className="flex flex-col gap-1 text-base font-semibold">
            {it.torrentio.sizeMovie}
            <TextInput className="w-44" inputMode="decimal" value={size.movie} onChange={(e) => setSize((s) => ({ ...s, movie: e.target.value }))} />
          </label>
          <label className="flex flex-col gap-1 text-base font-semibold">
            {it.torrentio.sizeSeries}
            <TextInput className="w-44" inputMode="decimal" value={size.series} onChange={(e) => setSize((s) => ({ ...s, series: e.target.value }))} />
          </label>
        </div>
      </Field>

      <Field label={it.torrentio.debridOpts}>
        <CheckGroup options={TORRENTIO_DEBRID_OPTIONS} value={cfg.debridoptions} onChange={(v) => set({ debridoptions: v })} cols="" />
      </Field>

      <div className="sticky bottom-0 -mx-2 flex flex-wrap items-center gap-4 rounded-2xl border border-white/10 bg-surface-2 p-4 shadow-2xl">
        <Button size="lg" variant="primary" loading={busy} onClick={() => void save()}>{it.torrentio.save}</Button>
        <Button size="lg" icon={<ExternalLink className="h-5 w-5" />} onClick={() => void openOfficial()}>{it.torrentio.official}</Button>
        <span className="text-base text-text-muted">{it.torrentio.officialHelp}</span>
      </div>
    </div>
  )
}
