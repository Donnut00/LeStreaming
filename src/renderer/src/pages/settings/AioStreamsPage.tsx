import { CheckCircle2, CircleSlash, Info } from 'lucide-react'
import { it } from '@shared/i18n/it'
import { useSettings } from '../../store/settingsStore'
import { formatDate } from '../../lib/format'
import { isAioStreamsConfigured, safeHost } from '../../lib/addonRoutes'
import { AioImportForm } from '../../components/forms/AioImportForm'
import { SectionTitle } from './SectionTitle'

export function AioStreamsPage(): JSX.Element {
  const aio = useSettings((s) => s.settings.aiostreams)
  const reload = useSettings((s) => s.load)
  const configured = isAioStreamsConfigured(aio)
  const instanceHost = safeHost(aio.instance) ?? aio.instance
  const needsTorrentioReimport =
    configured &&
    (aio.provisionedInstance ?? aio.instance) === 'https://aiostreams.elfhosted.com' &&
    (aio.skippedPresets ?? []).some((name) => /torrentio/i.test(name))
  return (
    <div className="flex flex-col gap-6">
      <SectionTitle back title={it.aio.title} intro={it.aio.intro} />
      <div className="grid divide-y divide-line overflow-hidden rounded-xl border border-line bg-panel md:grid-cols-3 md:divide-x md:divide-y-0">
        <div className="px-5 py-4">
          <div className="text-sm text-ink-muted">{it.aio.status}</div>
          <div
            className={`mt-1 flex items-center gap-2 text-base font-semibold ${
              configured ? 'text-semantic-good' : 'text-semantic-warn'
            }`}
          >
            {configured ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <CircleSlash className="h-4 w-4 shrink-0" />}
            <span>{configured ? it.aio.configured : it.aio.notConfigured}</span>
          </div>
        </div>
        <div className="px-5 py-4">
          <div className="text-sm text-ink-muted">{it.aio.instance}</div>
          <div className="mt-1 break-all font-mono text-sm font-medium text-ink-primary">{instanceHost}</div>
        </div>
        <div className="px-5 py-4">
          <div className="text-sm text-ink-muted">{it.aio.lastSync}</div>
          <div className="mt-1 font-mono text-sm font-medium tabular-nums text-ink-primary">
            {aio.lastSyncedAt ? formatDate(new Date(aio.lastSyncedAt).toISOString()) : it.aio.never}
          </div>
        </div>
      </div>
      {needsTorrentioReimport && (
        <div className="flex items-start gap-2.5 rounded-lg border border-semantic-warn/30 bg-panel px-4 py-3 text-sm text-ink-muted">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-semantic-warn" />
          <p>{it.aio.reimportForTorrentio}</p>
        </div>
      )}
      <AioImportForm onDone={() => void reload()} />
    </div>
  )
}
