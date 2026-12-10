import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, ArrowDown, ArrowUp, FileUp, Link2, Puzzle, Settings2, Trash2 } from 'lucide-react'
import { it } from '@shared/i18n/it'
import type { InstalledAddon } from '@shared/types'
import { api, errorMessage } from '../../lib/api'
import { configPageFor, isAlreadyInstalledError, reorderedAddonIds, safeHost } from '../../lib/addonRoutes'
import { useAsync } from '../../hooks/useAsync'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { Toggle } from '../../components/ui/Toggle'
import { EmptyState } from '../../components/ui/EmptyState'
import { TextInput } from '../../components/ui/Field'
import { HelpTip } from '../../components/ui/HelpTip'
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
      <div ref={ref} className={`text-base text-text-muted ${expanded ? '' : 'line-clamp-2'}`}>
        {text}
      </div>
      {(clamped || expanded) && (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
          className="mt-1 inline-flex min-h-[36px] items-center text-base font-semibold text-accent hover:underline"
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
  const iconBtn = 'flex h-12 w-12 items-center justify-center rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-30'

  return (
    <div className="flex flex-col gap-8">
      <SectionTitle title={it.addons.title} intro={it.addons.intro} />

      {q.loading && !q.data ? (
        <Skeleton className="h-48 w-full" />
      ) : q.error && !q.data ? (
        <EmptyState
          icon={<AlertTriangle className="h-14 w-14 text-amber-400" />}
          title={it.errors.loadFailed}
          body={q.error}
          action={<Button variant="primary" onClick={q.reload}>{it.common.retry}</Button>}
        />
      ) : addons.length === 0 ? (
        <EmptyState icon={<Puzzle className="h-14 w-14" />} title={it.addons.empty} />
      ) : (
        <>
          {q.error && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-amber-500/15 px-4 py-3 text-base text-amber-200">
              <span>{it.errors.staleWarning}</span>
              <Button onClick={q.reload}>{it.common.retry}</Button>
            </div>
          )}
          <ul className="flex flex-col gap-3">
          {addons.map((a, i) => {
            const page = configPageFor(a)
            const host = safeHost(a.manifestUrl)
            return (
              <li key={a.id} className="flex flex-wrap items-center gap-4 rounded-2xl bg-surface p-4">
                <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-surface-2">
                  {a.manifest.logo ? <img src={a.manifest.logo} alt="" className="h-full w-full object-contain" /> : <Puzzle className="h-8 w-8 text-text-muted" />}
                </div>
                <div className="min-w-[14rem] flex-1">
                  <div className="text-xl font-bold">{a.manifest.name}</div>
                  <AddonDescription text={a.manifest.description} />
                  {host && <div className="mt-0.5 text-sm text-text-muted/80">{host}</div>}
                </div>
                <Toggle label={`${it.addons.enabled}: ${a.manifest.name}`} checked={a.enabled} onChange={(v) => void run(() => api().addonsToggle(a.id, v))} />
                <div className="flex gap-2">
                  <button type="button" className={iconBtn} disabled={i === 0} aria-label={`${it.addons.moveUp}: ${a.manifest.name}`} onClick={() => move(a.id, 'up')}>
                    <ArrowUp className="h-6 w-6" />
                  </button>
                  <button type="button" className={iconBtn} disabled={i === addons.length - 1} aria-label={`${it.addons.moveDown}: ${a.manifest.name}`} onClick={() => move(a.id, 'down')}>
                    <ArrowDown className="h-6 w-6" />
                  </button>
                </div>
                {page && (
                  <Link
                    to={`/settings/addons/${page}`}
                    className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-white/10 bg-white/10 px-5 text-base font-semibold hover:bg-white/20"
                  >
                    <Settings2 className="h-5 w-5" /> {it.addons.configure}
                  </Link>
                )}
                {a.kind !== 'native' && (
                  <Button variant="danger" icon={<Trash2 className="h-5 w-5" />} onClick={() => setConfirm(a)}>
                    {it.addons.uninstall}
                  </Button>
                )}
              </li>
            )
          })}
          </ul>
        </>
      )}

      <section className="rounded-2xl bg-surface p-6">
        <h3 className="mb-2 flex items-center gap-2 text-xl font-semibold">
          <Link2 className="h-6 w-6" /> {it.addons.installTitle} <HelpTip text={it.addons.installHelp} />
        </h3>
        <p className="mb-4 text-base text-text-muted">{it.addons.installHelp}</p>
        <div className="flex flex-wrap gap-3">
          <div className="min-w-[18rem] flex-1">
            <TextInput value={url} onChange={(e) => setUrl(e.target.value)} placeholder={it.addons.installPlaceholder} aria-label={it.addons.installTitle} onKeyDown={(e) => e.key === 'Enter' && void install()} />
          </div>
          <Button variant="primary" size="lg" loading={installing} disabled={!url.trim()} onClick={() => void install()}>
            {it.addons.installButton}
          </Button>
        </div>
      </section>

      <section>
        <h3 className="mb-1 text-2xl font-bold">{it.addons.servicesTitle}</h3>
        <p className="mb-4 text-base text-text-muted">{it.addons.servicesHelp}</p>
        <div className="grid gap-3 md:grid-cols-3">
          {SERVICES.map((s) => (
            <Link key={s.to} to={`/settings/addons/${s.to}`} className="rounded-2xl bg-surface p-5 transition hover:bg-surface-hover">
              <div className="text-xl font-bold">{s.label}</div>
              <div className="text-base text-text-muted">{s.text}</div>
            </Link>
          ))}
        </div>
        <div className="mt-4 flex flex-col gap-3 rounded-2xl bg-surface p-5">
          <div className="text-xl font-semibold">{it.addons.importKeysTitle}</div>
          <p className="text-base text-text-muted">{it.addons.importKeysHelp}</p>
          <Button className="self-start" loading={importing} icon={<FileUp className="h-5 w-5" />} onClick={() => void importKeys()}>
            {it.addons.importKeysButton}
          </Button>
        </div>
      </section>

      <Modal
        open={!!confirm}
        title={it.addons.uninstallTitle}
        onClose={() => setConfirm(null)}
        footer={
          <>
            <Button size="lg" onClick={() => setConfirm(null)}>{it.common.cancel}</Button>
            <Button
              size="lg"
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
