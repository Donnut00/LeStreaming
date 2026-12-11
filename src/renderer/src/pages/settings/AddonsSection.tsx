import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, ArrowDown, ArrowUp, FileUp, Link2, Puzzle, Settings2, Trash2 } from 'lucide-react'
import { it } from '@shared/i18n/it'
import type { InstalledAddon } from '@shared/types'
import { api, errorMessage, isWeb } from '../../lib/api'
import { readJsonUpload } from '../../lib/jsonUpload'
import { configPageFor, isAlreadyInstalledError, reorderedAddonIds, safeHost } from '../../lib/addonRoutes'
import { useAsync } from '../../hooks/useAsync'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { Toggle } from '../../components/ui/Toggle'
import { EmptyState } from '../../components/ui/EmptyState'
import { Field, FieldGroup, TextInput } from '../../components/ui/Field'
import { Skeleton } from '../../components/ui/Skeleton'
import { useSettings } from '../../store/settingsStore'
import { toast } from '../../store/toastStore'
import { SectionTitle } from './SectionTitle'

const SERVICES = [
  { to: 'tmdb', label: 'TMDB', text: 'Titoli, trame e foto in italiano' },
  { to: 'trakt', label: 'Trakt', text: 'Cosa hai visto e consigli' },
  { to: 'aiostreams', label: 'AIOStreams', text: 'Tante fonti video in una' }
] as const

function AddonDescription({ text }: { text?: string }): JSX.Element | null {
  const [expanded, setExpanded] = useState(false)
  const [clamped, setClamped] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!text || expanded) return
    const el = ref.current
    if (!el) return
    const measure = (): void => {
      setClamped(el.clientHeight > 0 ? el.scrollHeight > el.clientHeight + 1 : text.length > 100)
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [text, expanded])

  if (!text) return null
  return (
    <>
      <div ref={ref} className={`mt-0.5 text-sm text-ink-muted ${expanded ? '' : 'line-clamp-2'}`}>{text}</div>
      {(clamped || expanded) && (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
          className="mt-1 inline-flex min-h-[32px] items-center text-sm font-medium text-brand hover:underline"
        >
          {expanded ? it.common.seeLess : it.common.seeMore}
        </button>
      )}
    </>
  )
}

export function AddonsSection(): JSX.Element {
  const q = useAsync(() => api().addonsList(), [], ['addons:changed'])
  const [confirm, setConfirm] = useState<InstalledAddon | null>(null)
  const [url, setUrl] = useState('')
  const [installing, setInstalling] = useState(false)
  const [importing, setImporting] = useState(false)

  const addons = [...(q.data ?? [])].sort((a, b) => a.order - b.order)

  const run = async (fn: () => Promise<unknown>): Promise<void> => {
    try {
      await fn()
      q.reload()
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  const install = async (): Promise<void> => {
    if (!url.trim()) return
    setInstalling(true)
    const prevIds = new Set(addons.map((a) => a.id))
    try {
      const installed = await api().addonsInstall(url.trim())
      if (prevIds.has(installed.id)) {
        toast.info(it.addons.alreadyInstalled)
      } else {
        toast.success(it.addons.installed)
      }
      setUrl('')
      q.reload()
    } catch (e) {
      if (isAlreadyInstalledError(e)) {
        toast.info(it.addons.alreadyInstalled)
      } else {
        toast.error(it.addons.installError)
      }
    } finally {
      setInstalling(false)
    }
  }

  const importKeys = async (): Promise<void> => {
    let path: string | null
    try {
      path = await api().dialogsOpenFile({ title: it.addons.importKeysTitle, filters: [{ name: 'JSON', extensions: ['json'] }] })
    } catch (e) {
      toast.error(errorMessage(e))
      return
    }
    if (!path) return
    setImporting(true)
    try {
      const r = await api().addonsImportKeysFromAioMetadata(path)
      await useSettings.getState().load()
      toast.success(it.addons.importKeysDone(r.importedKeys.length))
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setImporting(false)
    }
  }

  const ids = addons.map((a) => a.id)
  const move = (id: string, dir: 'up' | 'down'): void => {
    const next = reorderedAddonIds(ids, id, dir)
    if (next) void run(() => api().addonsReorder(next))
  }
  const iconBtn =
    'flex h-11 w-11 items-center justify-center rounded-lg border border-line bg-elevated text-ink-primary transition duration-150 ease-out hover:border-line-strong hover:bg-panel-hover disabled:cursor-not-allowed disabled:opacity-35'

  return (
    <div className="flex flex-col gap-8">
      <SectionTitle title={it.addons.title} intro={it.addons.intro} />

      {q.loading && !q.data ? (
        <Skeleton className="h-48 w-full" />
      ) : q.error && !q.data ? (
        <EmptyState
          icon={<AlertTriangle className="h-7 w-7 text-semantic-warn" />}
          title={it.errors.loadFailed}
          body={q.error}
          action={<Button variant="primary" onClick={q.reload}>{it.common.retry}</Button>}
        />
      ) : addons.length === 0 ? (
        <EmptyState icon={<Puzzle className="h-7 w-7" />} title={it.addons.empty} />
      ) : (
        <>
          {q.error && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-semantic-warn/30 bg-panel px-4 py-3 text-base text-semantic-warn">
              <span>{it.errors.staleWarning}</span>
              <Button onClick={q.reload}>{it.common.retry}</Button>
            </div>
          )}
          <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-panel">
            {addons.map((a, i) => {
              const page = configPageFor(a)
              const host = safeHost(a.manifestUrl)
              return (
                <li
                  key={a.id}
                  className="flex flex-wrap items-center gap-4 px-5 py-4 transition-colors duration-150 ease-out hover:bg-white/[0.02]"
                >
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-line bg-elevated">
                    {a.manifest.logo ? (
                      <img src={a.manifest.logo} alt="" className="h-full w-full object-contain p-1" />
                    ) : (
                      <Puzzle className="h-6 w-6 text-ink-muted" />
                    )}
                  </div>
                  <div className="min-w-[13rem] flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-base font-semibold text-ink-primary">{a.manifest.name}</span>
                      {host && <span className="font-mono text-xs text-ink-subtle">{host}</span>}
                    </div>
                    <AddonDescription text={a.manifest.description} />
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <Toggle
                      label={`${it.addons.enabled}: ${a.manifest.name}`}
                      checked={a.enabled}
                      onChange={(v) => void run(() => api().addonsToggle(a.id, v))}
                    />
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        className={iconBtn}
                        disabled={i === 0}
                        aria-label={`${it.addons.moveUp}: ${a.manifest.name}`}
                        title={it.addons.moveUp}
                        onClick={() => move(a.id, 'up')}
                      >
                        <ArrowUp className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        className={iconBtn}
                        disabled={i === addons.length - 1}
                        aria-label={`${it.addons.moveDown}: ${a.manifest.name}`}
                        title={it.addons.moveDown}
                        onClick={() => move(a.id, 'down')}
                      >
                        <ArrowDown className="h-4 w-4" />
                      </button>
                    </div>
                    {page && (
                      <Link
                        to={`/settings/addons/${page}`}
                        className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-line-strong bg-white/[0.08] px-3.5 text-sm font-semibold text-ink-primary transition duration-150 ease-out hover:bg-white/[0.14]"
                      >
                        <Settings2 className="h-4 w-4" /> {it.addons.configure}
                      </Link>
                    )}
                    {a.kind !== 'native' && (
                      <Button
                        variant="danger"
                        icon={<Trash2 className="h-4 w-4" />}
                        onClick={() => setConfirm(a)}
                      >
                        {it.addons.uninstall}
                      </Button>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        </>
      )}

      <FieldGroup>
        <Field grouped label={it.addons.installTitle} help={it.addons.installHelp} description={it.addons.installHelp}>
          <div className="flex flex-wrap gap-3">
            <div className="min-w-[16rem] flex-1">
              <TextInput
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder={it.addons.installPlaceholder}
                aria-label={it.addons.installTitle}
                onKeyDown={(e) => e.key === 'Enter' && void install()}
              />
            </div>
            <Button
              variant="primary"
              icon={<Link2 className="h-4 w-4" />}
              loading={installing}
              disabled={!url.trim()}
              onClick={() => void install()}
            >
              {it.addons.installButton}
            </Button>
          </div>
        </Field>
      </FieldGroup>

      <section className="flex flex-col gap-4">
        <div>
          <h3 className="font-display text-xl font-semibold tracking-tight text-ink-primary">
            {it.addons.servicesTitle}
          </h3>
          <p className="mt-1 max-w-[65ch] text-base text-ink-muted">{it.addons.servicesHelp}</p>
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          {SERVICES.map((s) => (
            <Link
              key={s.to}
              to={`/settings/addons/${s.to}`}
              className="group rounded-xl border border-line bg-panel p-4 transition duration-150 ease-out hover:border-line-strong hover:bg-elevated"
            >
              <div className="text-base font-semibold text-ink-primary group-hover:text-brand">{s.label}</div>
              <div className="mt-1 text-sm text-ink-muted">{s.text}</div>
            </Link>
          ))}
        </div>
        <FieldGroup>
          <Field inline grouped label={it.addons.importKeysTitle} description={it.addons.importKeysHelp}>
            {isWeb ? <label className="inline-flex min-h-[44px] cursor-pointer items-center rounded-lg bg-white/10 px-4 font-semibold">
              {it.addons.importKeysButton}<input className="sr-only" type="file" accept=".json,application/json" disabled={importing} onChange={(e) => {
                const file = e.currentTarget.files?.[0]; e.currentTarget.value = ''
                if (!file) return
                setImporting(true)
                void readJsonUpload(file).then((json) => api().addonsImportKeysFromAioMetadataJson(json)).then(async (r) => {
                  await useSettings.getState().load(); toast.success(it.addons.importKeysDone(r.importedKeys.length))
                }).catch((error: unknown) => toast.error(errorMessage(error))).finally(() => setImporting(false))
              }} />
            </label> : <Button loading={importing} icon={<FileUp className="h-4 w-4" />} onClick={() => void importKeys()}>
              {it.addons.importKeysButton}
            </Button>}
          </Field>
        </FieldGroup>
      </section>

      <Modal
        open={!!confirm}
        title={it.addons.uninstallTitle}
        onClose={() => setConfirm(null)}
        footer={
          <>
            <Button onClick={() => setConfirm(null)}>{it.common.cancel}</Button>
            <Button
              variant="danger"
              onClick={() => {
                const a = confirm
                setConfirm(null)
                if (a) void run(() => api().addonsUninstall(a.id))
              }}
            >
              {it.addons.uninstall}
            </Button>
          </>
        }
      >
        {confirm && it.addons.uninstallBody(confirm.manifest.name)}
      </Modal>
    </div>
  )
}
