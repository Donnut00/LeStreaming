import { useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { it } from '@shared/i18n/it'
import type { TorrentioConfig } from '@shared/types'
import { api, errorMessage, isWeb } from '../../lib/api'
import { parseLimitInput, parseSize, validateAndBuildSize } from '../../lib/torrentioForm'
import { useSettings } from '../../store/settingsStore'
import { toast } from '../../store/toastStore'
import { Button } from '../../components/ui/Button'
import { Field, FieldGroup, TextInput } from '../../components/ui/Field'
import { SectionTitle } from './SectionTitle'
import {
  TORRENTIO_DEBRID_OPTIONS,
  TORRENTIO_LANGUAGES,
  TORRENTIO_PROVIDERS,
  TORRENTIO_QUALITY_FILTER,
  TORRENTIO_SORT,
  type Option
} from '@shared/torrentioOptions'

function CheckGroup({
  options,
  value,
  onChange,
  cols = 'grid-cols-[repeat(auto-fill,minmax(17rem,1fr))]'
}: {
  options: Option[]
  value: string[]
  onChange: (v: string[]) => void
  cols?: string
}): JSX.Element {
  const toggle = (v: string): void => onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v])
  return (
    <div className={`grid gap-2 ${cols}`}>
      {options.map((o) => {
        const checked = value.includes(o.value)
        return (
          <label
            key={o.value}
            className={`flex min-h-[44px] cursor-pointer items-center gap-3 rounded-lg border px-3.5 py-2 text-sm font-medium transition duration-150 ease-out ${
              checked
                ? 'border-line-strong bg-elevated text-ink-primary'
                : 'border-line bg-canvas text-ink-muted hover:border-line-strong hover:text-ink-primary'
            }`}
          >
            <input
              type="checkbox"
              className="h-4 w-4 shrink-0"
              checked={checked}
              onChange={() => toggle(o.value)}
            />
            <span>{o.label}</span>
          </label>
        )
      })}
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
    <div className="flex flex-col gap-6">
      <SectionTitle back title={it.torrentio.title} intro={it.torrentio.intro} />

      <FieldGroup>
        <Field grouped label={it.torrentio.providers} description={it.torrentio.providersHelp}>
          {cfg.providers.length === 0 && (
            <p className="mb-2 text-sm font-medium text-ink-primary">Tutti i siti (consigliato)</p>
          )}
          <CheckGroup options={TORRENTIO_PROVIDERS} value={cfg.providers} onChange={(v) => set({ providers: v })} />
        </Field>

        <Field grouped label={it.torrentio.sort} description={it.torrentio.sortHelp}>
          <div className="flex flex-col gap-2" role="radiogroup" aria-label={it.torrentio.sort}>
            {TORRENTIO_SORT.map((o) => {
              const selected = cfg.sort === o.value
              return (
                <label
                  key={o.value}
                  className={`flex min-h-[48px] cursor-pointer items-start gap-3 rounded-lg border px-4 py-3 transition duration-150 ease-out ${
                    selected
                      ? 'border-line-strong bg-elevated text-ink-primary'
                      : 'border-line bg-canvas text-ink-muted hover:border-line-strong hover:text-ink-primary'
                  }`}
                >
                  <input
                    type="radio"
                    name="torrentio-sort"
                    className="mt-1 h-4 w-4 shrink-0"
                    checked={selected}
                    onChange={() => set({ sort: o.value as TorrentioConfig['sort'] })}
                  />
                  <span>
                    <span className="block text-base font-medium text-ink-primary">{o.label}</span>
                    <span className="block text-sm text-ink-muted">{o.help}</span>
                  </span>
                </label>
              )
            })}
          </div>
        </Field>

        <Field grouped label={it.torrentio.languages} description={it.torrentio.languagesHelp}>
          <CheckGroup options={TORRENTIO_LANGUAGES} value={cfg.languages} onChange={(v) => set({ languages: v })} />
        </Field>

        <Field grouped label={it.torrentio.exclude} description={it.torrentio.excludeHelp}>
          <CheckGroup options={TORRENTIO_QUALITY_FILTER} value={cfg.qualityfilter} onChange={(v) => set({ qualityfilter: v })} />
        </Field>

        <Field inline grouped label={it.torrentio.limit} description={it.torrentio.limitHelp}>
          <div className="w-44">
            <TextInput
              type="number"
              min={0}
              inputMode="numeric"
              className="font-mono tabular-nums"
              placeholder={it.torrentio.limitPlaceholder}
              aria-label={it.torrentio.limit}
              value={cfg.limit ?? ''}
              onChange={(e) => set({ limit: parseLimitInput(e.target.value) })}
            />
          </div>
        </Field>

        <Field grouped label={`${it.torrentio.sizeMovie} / ${it.torrentio.sizeSeries}`} description={it.torrentio.sizeHelp}>
          <div className="flex flex-wrap gap-4">
            <label className="flex flex-col gap-1.5 text-sm font-medium text-ink-muted">
              {it.torrentio.sizeMovie}
              <TextInput
                className="w-40 font-mono tabular-nums"
                inputMode="decimal"
                value={size.movie}
                onChange={(e) => {
                  setSizeError(null)
                  setSize((s) => ({ ...s, movie: e.target.value }))
                }}
              />
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-medium text-ink-muted">
              {it.torrentio.sizeSeries}
              <TextInput
                className="w-40 font-mono tabular-nums"
                inputMode="decimal"
                value={size.series}
                onChange={(e) => {
                  setSizeError(null)
                  setSize((s) => ({ ...s, series: e.target.value }))
                }}
              />
            </label>
          </div>
          {Boolean(size.movie.trim()) !== Boolean(size.series.trim()) && (
            <p className="mt-2 text-sm text-ink-muted">{it.torrentio.sizeSingleNote}</p>
          )}
          {sizeError && (
            <p className="mt-2 text-sm font-medium text-semantic-danger" role="alert">
              {sizeError}
            </p>
          )}
        </Field>

        <Field grouped label={it.torrentio.debridOpts} description={it.torrentio.debridOptsHelp}>
          <CheckGroup options={TORRENTIO_DEBRID_OPTIONS} value={cfg.debridoptions} onChange={(v) => set({ debridoptions: v })} cols="" />
        </Field>
      </FieldGroup>

      <div className="sticky bottom-0 bg-canvas pb-2 pt-3">
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line-strong bg-panel p-4 shadow-[0_16px_40px_rgba(0,0,0,0.6)]">
          <Button variant="primary" loading={busy} onClick={() => void save()}>
            {it.torrentio.save}
          </Button>
          {!isWeb && <><Button disabled={busy} icon={<ExternalLink className="h-4 w-4" />} onClick={() => void openOfficial()}>
            {it.torrentio.official}
          </Button>
          <span className="text-sm text-ink-muted">{it.torrentio.officialHelp}</span></>}
        </div>
      </div>
    </div>
  )
}
