import { useState } from 'react'
import { CheckCircle2, CircleSlash } from 'lucide-react'
import { it } from '@shared/i18n/it'
import { useSettings } from '../../store/settingsStore'
import { formatDate } from '../../lib/format'
import { AioImportForm } from '../../components/forms/AioImportForm'
import { SectionTitle } from './SectionTitle'

export function AioStreamsPage(): JSX.Element {
  const aio = useSettings((s) => s.settings.aiostreams)
  const reload = useSettings((s) => s.load)
  const [, force] = useState(0)
  const configured = aio.configured && aio.hasPassword
  return (
    <div className="flex flex-col gap-5">
      <SectionTitle back title={it.aio.title} intro={it.aio.intro} />
      <div className="grid gap-3 rounded-2xl bg-surface p-6 text-lg md:grid-cols-3">
        <div>
          <div className="text-base text-text-muted">{it.aio.status}</div>
          <div className={`flex items-center gap-2 font-bold ${configured ? 'text-good' : 'text-amber-300'}`}>
            {configured ? <CheckCircle2 className="h-6 w-6" /> : <CircleSlash className="h-6 w-6" />}
            {configured ? it.aio.configured : it.aio.notConfigured}
          </div>
        </div>
        <div>
          <div className="text-base text-text-muted">{it.aio.instance}</div>
          <div className="break-all font-semibold">{aio.instance}</div>
        </div>
        <div>
          <div className="text-base text-text-muted">{it.aio.lastSync}</div>
          <div className="font-semibold">{aio.lastSyncedAt ? formatDate(new Date(aio.lastSyncedAt).toISOString()) : it.aio.never}</div>
        </div>
      </div>
      <AioImportForm
        onDone={() => {
          void reload()
          force((n) => n + 1)
        }}
      />
    </div>
  )
}
