import { useEffect, useState } from 'react'
import { FileUp } from 'lucide-react'
import { it } from '@shared/i18n/it'
import type { AioStreamsState } from '@shared/types'
import { api, errorMessage } from '../../lib/api'
import { Button } from '../ui/Button'
import { toast } from '../../store/toastStore'

/** Import an exported AIOStreams config; defaults to the file found by addonsFindAioStreamsExport(). */
export function AioImportForm({ onDone }: { onDone?: (s: AioStreamsState) => void }): JSX.Element {
  const [found, setFound] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [skipped, setSkipped] = useState<string[]>([])

  useEffect(() => {
    api().addonsFindAioStreamsExport().then(setFound).catch(() => undefined)
  }, [])

  const run = async (path: string): Promise<void> => {
    setBusy(true)
    try {
      const state = await api().addonsProvisionAioStreams(path)
      setDone(true)
      setSkipped(state.skippedPresets ?? [])
      toast.success(it.aio.done)
      onDone?.(state)
    } catch (e) {
      toast.error(`${it.aio.error} ${errorMessage(e, '')}`.trim())
    } finally {
      setBusy(false)
    }
  }

  const pick = async (): Promise<void> => {
    let p: string | null
    try {
      p = await api().dialogsOpenFile({
        title: it.aio.import,
        defaultPath: found ?? undefined,
        filters: [{ name: 'JSON', extensions: ['json'] }]
      })
    } catch (e) {
      toast.error(errorMessage(e))
      return
    }
    if (p) await run(p)
  }

  const fileName = found?.split(/[\\/]/).pop()

  return (
    <div className="flex flex-col gap-4 rounded-2xl bg-surface p-6">
      <p className="text-lg text-text-muted">{it.aio.importHelp}</p>
      {found && (
        <div className="rounded-xl bg-white/5 p-4 text-lg">
          {it.aio.found} <strong className="break-all">{fileName}</strong>
        </div>
      )}
      <div className="flex flex-wrap gap-3">
        {found && (
          <Button variant="primary" size="lg" loading={busy} onClick={() => void run(found)}>
            {busy ? it.aio.importing : it.aio.useFound}
          </Button>
        )}
        <Button size="lg" variant={found ? 'secondary' : 'primary'} icon={<FileUp className="h-5 w-5" />} disabled={busy} onClick={() => void pick()}>
          {found ? it.aio.importFile : it.aio.import}
        </Button>
      </div>
      {done && <div className="text-lg font-semibold text-good">{it.aio.done}</div>}
      {done && skipped.length > 0 && (
        <p className="text-lg text-text-muted">
          {it.aio.skipped} <strong>{skipped.join(', ')}</strong>
        </p>
      )}
    </div>
  )
}
