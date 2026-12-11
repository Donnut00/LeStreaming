import { useEffect, useState } from 'react'
import { CheckCircle2, FileUp, Info } from 'lucide-react'
import { it } from '@shared/i18n/it'
import type { AioStreamsState } from '@shared/types'
import { api, errorMessage, isWeb } from '../../lib/api'
import { readJsonUpload } from '../../lib/jsonUpload'
import { Button } from '../ui/Button'
import { FieldGroup } from '../ui/Field'
import { toast } from '../../store/toastStore'

/** Import an exported AIOStreams config; defaults to the file found by addonsFindAioStreamsExport(). */
export function AioImportForm({ onDone }: { onDone?: (s: AioStreamsState) => void }): JSX.Element {
  const [found, setFound] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [skipped, setSkipped] = useState<string[]>([])

  useEffect(() => {
    if (!isWeb) api().addonsFindAioStreamsExport().then(setFound).catch(() => undefined)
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
    <FieldGroup>
      <div className="flex flex-col gap-4 px-5 py-5">
        <p className="max-w-[65ch] text-base text-ink-muted">{it.aio.importHelp}</p>
        {found && (
          <div className="rounded-lg border border-line bg-canvas px-4 py-3 text-sm text-ink-muted">
            {it.aio.found} <strong className="break-all font-mono text-ink-primary">{fileName}</strong>
          </div>
        )}
        <div className="flex flex-wrap gap-3">
          {found && (
            <Button variant="primary" loading={busy} onClick={() => void run(found)}>
              {busy ? it.aio.importing : it.aio.useFound}
            </Button>
          )}
          {isWeb ? <label className="inline-flex min-h-[44px] cursor-pointer items-center rounded-lg bg-brand px-4 font-semibold text-black">
            {it.aio.import}<input className="sr-only" type="file" accept=".json,application/json" disabled={busy} onChange={(e) => {
              const file = e.currentTarget.files?.[0]; e.currentTarget.value = ''
              if (!file) return
              setBusy(true)
              void readJsonUpload(file).then((json) => api().addonsProvisionAioStreamsJson(json)).then((state) => {
                setDone(true); setSkipped(state.skippedPresets ?? []); toast.success(it.aio.done); onDone?.(state)
              }).catch((error: unknown) => toast.error(errorMessage(error))).finally(() => setBusy(false))
            }} />
          </label> : <Button
            variant={found ? 'secondary' : 'primary'}
            icon={<FileUp className="h-4 w-4" />}
            disabled={busy}
            onClick={() => void pick()}
          >
            {found ? it.aio.importFile : it.aio.import}
          </Button>}
        </div>
        {done && (
          <div className="flex items-center gap-2 text-sm font-semibold text-semantic-good">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{it.aio.done}</span>
          </div>
        )}
        {done && skipped.length > 0 && (
          <div className="flex items-start gap-2.5 rounded-lg border border-semantic-warn/30 bg-canvas px-4 py-3 text-sm text-ink-muted">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-semantic-warn" />
            <p>
              {it.aio.skipped} <strong className="font-mono text-ink-primary">{skipped.join(', ')}</strong>
            </p>
          </div>
        )}
      </div>
    </FieldGroup>
  )
}
