import { useEffect, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { it } from '@shared/i18n/it'
import { api, errorMessage, openExternal } from '../../lib/api'
import { Button } from '../ui/Button'
import { TextInput } from '../ui/Field'
import { toast } from '../../store/toastStore'

export function TmdbKeyForm({ onSaved }: { onSaved?: () => void }): JSX.Element {
  const [key, setKey] = useState('')
  const [hasKey, setHasKey] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api().secretsHas('tmdb:apiKey').then((s) => setHasKey(s.exists)).catch(() => undefined)
  }, [])

  const save = async (): Promise<void> => {
    if (!key.trim()) return
    setBusy(true)
    try {
      await api().secretsSet('tmdb:apiKey', key.trim())
      setHasKey(true)
      setKey('')
      toast.success(it.tmdb.saved)
      onSaved?.()
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="rounded-2xl bg-surface p-6">
        <label htmlFor="tmdb-key" className="mb-2 block text-xl font-semibold">{it.tmdb.keyLabel}</label>
        <p className="mb-4 text-base text-text-muted">{it.tmdb.optional}</p>
        <div className="flex flex-wrap gap-3">
          <div className="min-w-[18rem] flex-1">
            <TextInput
              id="tmdb-key"
              type="password"
              autoComplete="off"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder={hasKey ? it.tmdb.stored : it.tmdb.keyPlaceholder}
            />
          </div>
          <Button variant="primary" size="lg" loading={busy} disabled={!key.trim()} onClick={() => void save()}>
            {it.common.save}
          </Button>
        </div>
      </div>
      <div className="rounded-2xl bg-surface p-6">
        <h3 className="mb-3 text-xl font-semibold">{it.tmdb.howTitle}</h3>
        <ol className="mb-5 list-decimal space-y-2 pl-6 text-lg leading-relaxed text-text-primary/90">
          <li>{it.tmdb.how1}</li>
          <li>{it.tmdb.how2}</li>
          <li>{it.tmdb.how3}</li>
          <li>{it.tmdb.how4}</li>
        </ol>
        <Button icon={<ExternalLink className="h-5 w-5" />} onClick={() => openExternal('https://www.themoviedb.org/settings/api')}>
          {it.tmdb.openSite}
        </Button>
      </div>
    </div>
  )
}
