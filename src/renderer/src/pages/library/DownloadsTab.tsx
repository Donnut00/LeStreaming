import { useEffect, useState } from 'react'
import { FolderOpen, Play, RefreshCw, Download, Trash2 } from 'lucide-react'
import type { DownloadedFile } from '@shared/types'
import { it } from '@shared/i18n/it'
import { useDownloadsStore } from '../../store/downloadsStore'
import { useSettings } from '../../store/settingsStore'
import { errorMessage } from '../../lib/api'
import { toast } from '../../store/toastStore'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { EmptyState } from '../../components/ui/EmptyState'
import { size } from '../../components/DownloadsMenu'

export function DownloadsTab(): JSX.Element {
  const { files, defaultDir, loadingFiles, filesError, refreshFiles, playFile, deleteFile, openFolder } = useDownloadsStore()
  const [confirmFile, setConfirmFile] = useState<DownloadedFile | null>(null)
  const [deleting, setDeleting] = useState(false)
  const downloadDir = useSettings((s) => s.settings.downloadDir)
  const effectiveDir = downloadDir.trim() || defaultDir
  useEffect(() => { void refreshFiles() }, [refreshFiles])
  const open = (filePath?: string): void => { void openFolder(filePath).catch((err) => toast.error(errorMessage(err))) }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-ink-muted">{it.downloads.fileCount(files.length)}</p>
        <div className="flex gap-2">
          <Button icon={<RefreshCw className="h-4 w-4" />} loading={loadingFiles} onClick={() => void refreshFiles()}>{it.downloads.refresh}</Button>
          <Button icon={<FolderOpen className="h-4 w-4" />} onClick={() => open()}>{it.downloads.openFolder}</Button>
        </div>
      </div>
      <p className="truncate text-xs text-ink-muted" title={effectiveDir}>{effectiveDir}</p>
      {filesError && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-lg border border-line bg-panel p-3">
          <p className="text-sm text-danger">{filesError}</p>
          <Button onClick={() => void refreshFiles()}>{it.common.retry}</Button>
        </div>
      )}
      {!filesError && files.length === 0 && !loadingFiles && (
        <EmptyState icon={<Download className="h-7 w-7" />} title={it.downloads.emptyFiles} />
      )}
      <ul className="space-y-2">
        {files.map((f) => (
          <li key={f.filePath} className="flex items-center justify-between gap-3 rounded-lg border border-line bg-panel p-3">
            <div className="min-w-0">
              <p className="truncate text-base font-semibold text-ink-primary">{f.title}</p>
              <p className="truncate text-xs text-ink-muted">{f.filename} · {size(f.sizeBytes)} · {new Date(f.modifiedAt).toLocaleString('it-IT')}</p>
            </div>
            <div className="flex shrink-0 gap-2">
              <Button variant="primary" icon={<Play className="h-4 w-4" />} onClick={() => void playFile(f.filePath)}>{it.common.play}</Button>
              <Button aria-label={it.downloads.showFile} title={it.downloads.showFile} icon={<FolderOpen className="h-4 w-4" />} onClick={() => open(f.filePath)} />
              <Button variant="ghost" className="hover:text-danger" aria-label={it.downloads.deleteFile} title={it.downloads.deleteFile} icon={<Trash2 className="h-4 w-4" />} onClick={() => setConfirmFile(f)} />
            </div>
          </li>
        ))}
      </ul>
      <Modal open={!!confirmFile} title={it.downloads.deleteConfirmTitle} onClose={() => { if (!deleting) setConfirmFile(null) }} locked={deleting} footer={
        <>
          <Button variant="ghost" disabled={deleting} onClick={() => setConfirmFile(null)}>{it.common.cancel}</Button>
          <Button variant="danger" loading={deleting} onClick={() => {
            if (!confirmFile || deleting) return
            setDeleting(true)
            void deleteFile(confirmFile.filePath).then((ok) => { setDeleting(false); if (ok) setConfirmFile(null) })
          }}>{it.common.delete}</Button>
        </>
      }>
        {confirmFile ? it.downloads.deleteConfirmBody(confirmFile.title) : null}
      </Modal>
    </div>
  )
}
