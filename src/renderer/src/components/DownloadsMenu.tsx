import { useNavigate } from 'react-router-dom'
import { useEffect, useRef, useState } from 'react'
import { Download, FolderOpen, Play } from 'lucide-react'
import { it } from '@shared/i18n/it'
import type { DownloadItem } from '@shared/types'
import { useDownloadsStore } from '../store/downloadsStore'
import { errorMessage } from '../lib/api'
import { toast } from '../store/toastStore'
import { Button } from './ui/Button'
import { ProgressBar } from './ui/ProgressBar'

const MB = 1024 * 1024
export const size = (b: number): string => (b >= 1024 * MB ? `${(b / 1024 / MB).toFixed(2)} GB` : `${(b / MB).toFixed(1)} MB`)
const pct = (i: DownloadItem): number => (i.totalBytes ? (i.downloadedBytes / i.totalBytes) * 100 : 0)

function statusText(i: DownloadItem): string {
  if (i.status === 'downloading') {
    const speed = i.speedBytesPerSec ? ` · ${size(i.speedBytesPerSec)}/s` : ''
    return `${i.totalBytes ? `${Math.round(pct(i))}%` : it.downloads.downloading}${speed}`
  }
  return it.downloads[i.status]
}

export function DownloadsMenu(): JSX.Element | null {
  const { items, files, filesError, cancel, clearFinished, openFolder, refreshFiles, playFile } = useDownloadsStore()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    void refreshFiles()
    const onDown = (e: MouseEvent): void => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, refreshFiles])

  if (items.length === 0 && files.length === 0 && !filesError) return null

  const norm = (p: string): string => { const s = p.replace(/\\/g, '/'); return /^[a-zA-Z]:[\\/]|^\\/.test(p) ? s.toLowerCase() : s } // lowercase only Windows paths
  const sessionPaths = new Set(items.filter((i) => i.status === 'completed' && i.filePath).map((i) => norm(i.filePath!)))
  const diskFiles = files.filter((f) => !sessionPaths.has(norm(f.filePath))).slice(0, 8)
  const play = (filePath: string): void => { setOpen(false); void playFile(filePath) }

  const activeItem = items.find((i) => i.status === 'downloading' || i.status === 'resolving')
  const pendingCount = items.filter((i) => i.status === 'queued' || i.status === 'resolving' || i.status === 'downloading').length
  const hasFinished = items.some((i) => ['completed', 'error', 'cancelled'].includes(i.status))
  const badge = activeItem?.status === 'downloading' && (activeItem.totalBytes ?? 0) > 0
    ? `${Math.round(pct(activeItem))}%${pendingCount === 1 ? '' : ` (${pendingCount})`}`
    : String(pendingCount || items.length || files.length)

  return (
    <div ref={root} className="relative shrink-0">
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={it.downloads.title}
        title={it.downloads.title}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-line bg-panel/80 px-3 text-sm font-medium text-ink-muted transition duration-150 ease-out hover:border-line-strong hover:text-ink-primary"
      >
        <Download className="h-5 w-5" aria-hidden="true" />
        <span className={`rounded-full px-2 py-0.5 text-xs tabular-nums ${pendingCount ? 'bg-brand text-brand-ink' : 'bg-white/10'}`}>{badge}</span>
      </button>
      {open && (
        <div role="dialog" aria-label={it.downloads.title} className="absolute right-0 top-full z-50 mt-2 w-96 max-w-[92vw] rounded-xl border border-line-strong bg-surface-raised p-3 shadow-2xl">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-ink-primary">{it.downloads.title}</h2>
            <div className="flex gap-2">
              <Button icon={<FolderOpen className="h-4 w-4" />} onClick={() => void openFolder().catch((err) => toast.error(errorMessage(err)))}>{it.downloads.openFolder}</Button>
              {hasFinished && <Button onClick={() => void clearFinished().catch((err) => toast.error(errorMessage(err)))}>{it.downloads.clearFinished}</Button>}
            </div>
          </div>
          {filesError && files.length === 0 && (
            <div role="alert" className="flex items-center justify-between gap-2">
              <p className="text-xs text-danger">{filesError}</p>
              <Button onClick={() => void refreshFiles()}>{it.common.retry}</Button>
            </div>
          )}
          <ul className="max-h-[60vh] space-y-2 overflow-y-auto">
            {items.map((i) => (
              <li key={i.id} className="rounded-lg border border-line bg-panel p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-ink-primary">
                      {i.title}
                      {i.episodeLabel && !i.title.includes(i.episodeLabel) && ` · ${i.episodeLabel}`}
                    </p>
                    <p className="truncate text-xs text-ink-muted">{i.addonName}</p>
                  </div>
                  <span className="shrink-0 text-xs text-ink-muted">{statusText(i)}</span>
                </div>
                {i.status === 'downloading' && (
                  <div className="mt-2 space-y-1">
                    <ProgressBar value={pct(i)} label={i.title} />
                    <p className="text-xs tabular-nums text-ink-muted">
                      {size(i.downloadedBytes)}{i.totalBytes ? ` / ${size(i.totalBytes)}` : ''}
                    </p>
                  </div>
                )}
                {i.status === 'error' && i.error && <p className="mt-1 text-xs text-danger">{i.error}</p>}
                {(i.status === 'queued' || i.status === 'resolving' || i.status === 'downloading') && (
                  <Button className="mt-2" onClick={() => void cancel(i.id).catch((err) => toast.error(errorMessage(err)))}>{it.downloads.cancel}</Button>
                )}
                {i.status === 'completed' && i.filePath && (
                  <div className="mt-2 flex gap-2">
                    <Button variant="primary" icon={<Play className="h-4 w-4" />} aria-label={it.downloads.playOffline} title={it.downloads.playOffline} onClick={() => play(i.filePath!)}>{it.common.play}</Button>
                    <Button onClick={() => void openFolder(i.filePath).catch((err) => toast.error(errorMessage(err)))}>{it.downloads.showFile}</Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
          {diskFiles.length > 0 && (
            <section className="mt-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-ink-primary">{it.downloads.downloadedFiles}</h3>
                <Button variant="ghost" onClick={() => { setOpen(false); navigate('/library?tab=downloads') }}>{it.downloads.viewAll}</Button>
              </div>
              <ul className="max-h-[40vh] space-y-2 overflow-y-auto">
                {diskFiles.map((f) => (
                  <li key={f.filePath} className="flex items-center justify-between gap-2 rounded-lg border border-line bg-panel p-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-ink-primary">{f.title}</p>
                      <p className="text-xs text-ink-muted">{size(f.sizeBytes)}</p>
                    </div>
                    <div className="flex shrink-0 gap-1">
                      <Button variant="primary" aria-label={it.downloads.playOffline} title={it.downloads.playOffline} icon={<Play className="h-4 w-4" />} onClick={() => play(f.filePath)} />
                      <Button aria-label={it.downloads.showFile} title={it.downloads.showFile} icon={<FolderOpen className="h-4 w-4" />} onClick={() => void openFolder(f.filePath).catch((err) => toast.error(errorMessage(err)))} />
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </div>
  )
}