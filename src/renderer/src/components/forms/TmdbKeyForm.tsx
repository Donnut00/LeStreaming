import { useEffect, useState } from 'react'
import { ExternalLink, KeyRound } from 'lucide-react'
import { it } from '@shared/i18n/it'
import { api, errorMessage, openExternal } from '../../lib/api'
import { Button } from '../ui/Button'
import { FieldGroup, TextInput } from '../ui/Field'
import { toast } from '../../store/toastStore'

export function TmdbKeyForm({ onSaved }: { onSaved?: () => void }): JSX.Element {
  const [key, setKey] = useState('')
  const [hasKey, setHasKey] = useState(false)
  const [statusError, setStatusError] = useState<string | null>(null)
  const [statusTick, setStatusTick] = useState(0)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let alive = true
    setStatusError(null)
    api()
      .secretsHas('tmdb:apiKey')
      .then((s) => alive && setHasKey(s.exists))
      .catch((e) => alive && setStatusError(errorMessage(e, it.errors.statusCheckFailed)))
    return () => {
      alive = false
    }
  }, [statusTick])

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
      <FieldGroup>
        <div className="px-5 py-5">
          <label htmlFor="tmdb-key" className="flex items-center gap-2 text-base font-semibold text-ink-primary">
            <KeyRound className="h-4 w-4 text-ink-muted" /> {it.tmdb.keyLabel}
          </label>
          <p className="mt-1 max-w-[65ch] text-sm text-ink-muted">{it.tmdb.optional}</p>
          <div className="mt-4 flex flex-wrap gap-3">
            <div className="min-w-[16rem] flex-1">
              <TextInput
                id="tmdb-key"
                type="password"
                autoComplete="off"
                value={key}
                onChange={(e) => setKey(e.target.value)}
                placeholder={hasKey ? it.tmdb.stored : it.tmdb.keyPlaceholder}
              />
            </div>
            <Button variant="primary" loading={busy} disabled={!key.trim()} onClick={() => void save()}>
              {it.common.save}
            </Button>
          </div>
          {statusError && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-semantic-warn/30 bg-canvas px-4 py-3 text-sm text-semantic-warn">
              <span>{statusError}</span>
              <Button onClick={() => setStatusTick((t) => t + 1)}>{it.common.retry}</Button>
            </div>
          )}
        </div>
      </FieldGroup>

      <FieldGroup>
        <div className="px-5 py-5">
          <h3 className="font-display text-lg font-semibold text-ink-primary">{it.tmdb.howTitle}</h3>
          <ol className="mt-3 list-decimal space-y-2 pl-5 text-base leading-relaxed text-ink-muted">
            <li>{it.tmdb.how1}</li>
            <li>{it.tmdb.how2}</li>
            <li>{it.tmdb.how3}</li>
            <li>{it.tmdb.how4}</li>
          </ol>
          <div className="mt-5">
            <Button icon={<ExternalLink className="h-4 w-4" />} onClick={() => openExternal('https://www.themoviedb.org/settings/api')}>
              {it.tmdb.openSite}
            </Button>
          </div>
        </div>
      </FieldGroup>
    </div>
  )
}
