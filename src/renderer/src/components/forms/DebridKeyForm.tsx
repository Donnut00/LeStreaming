import { useEffect, useState } from 'react'
import { CheckCircle2, ExternalLink, KeyRound, XCircle } from 'lucide-react'
import { it } from '@shared/i18n/it'
import type { DebridVerifyResult } from '@shared/types'
import { api, errorMessage, openExternal } from '../../lib/api'
import { formatDate } from '../../lib/format'
import { Button } from '../ui/Button'
import { TextInput } from '../ui/Field'
import { toast } from '../../store/toastStore'

export const ALLDEBRID_KEYS_URL = 'https://alldebrid.com/apikeys/'

function statusText(r: DebridVerifyResult): string {
  if (!r.ok) return r.error ?? it.debrid.invalid
  if (r.isPremium === false) return it.debrid.notPremium
  const d = r.premiumUntil ? formatDate(new Date(r.premiumUntil).toISOString()) : ''
  return d ? it.debrid.activeUntil(d) : it.debrid.activeNoDate
}

/** AllDebrid key input + verify + step-by-step help (used in Settings and Onboarding). */
export function DebridKeyForm({ onSaved }: { onSaved?: (ok: boolean) => void }): JSX.Element {
  const [key, setKey] = useState('')
  const [hasKey, setHasKey] = useState(false)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<DebridVerifyResult | null>(null)

  useEffect(() => {
    let alive = true
    api()
      .secretsHas('debrid:alldebrid')
      .then((s) => {
        if (!alive) return
        setHasKey(s.exists)
        if (s.exists) api().addonsVerifyDebrid().then((r) => alive && setResult(r)).catch(() => undefined)
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [])

  const save = async (): Promise<void> => {
    const k = key.trim()
    if (!k) return
    setBusy(true)
    try {
      const check = await api().addonsVerifyDebrid(k)
      setResult(check)
      if (!check.ok) {
        onSaved?.(false)
        return
      }
      await api().secretsSet('debrid:alldebrid', k)
      setHasKey(true)
      setKey('')
      await api().addonsRefreshDebrid?.()
      toast.success(it.settings.saved)
      onSaved?.(true)
    } catch (e) {
      setResult({ ok: false, error: errorMessage(e) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="rounded-2xl bg-surface p-6">
        <label className="mb-2 flex items-center gap-2 text-xl font-semibold" htmlFor="debrid-key">
          <KeyRound className="h-6 w-6" /> {it.debrid.keyLabel}
        </label>
        <p className="mb-4 text-base text-text-muted">{it.debrid.helpKey}</p>
        <div className="flex flex-wrap gap-3">
          <div className="min-w-[18rem] flex-1">
            <TextInput
              id="debrid-key"
              type="password"
              autoComplete="off"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder={hasKey ? it.debrid.stored : it.debrid.keyPlaceholder}
              onKeyDown={(e) => e.key === 'Enter' && void save()}
            />
          </div>
          <Button variant="primary" size="lg" loading={busy} disabled={!key.trim()} onClick={() => void save()}>
            {busy ? it.debrid.saving : it.debrid.save}
          </Button>
        </div>
        {result && (
          <div
            className={`mt-4 flex items-center gap-3 rounded-xl p-4 text-lg font-semibold ${result.ok && result.isPremium !== false ? 'bg-good/15 text-good' : 'bg-red-500/15 text-red-300'}`}
          >
            {result.ok && result.isPremium !== false ? <CheckCircle2 className="h-7 w-7 shrink-0" /> : <XCircle className="h-7 w-7 shrink-0" />}
            {statusText(result)}
          </div>
        )}
      </div>

      <div className="rounded-2xl bg-surface p-6">
        <h3 className="mb-3 text-xl font-semibold">{it.debrid.howTitle}</h3>
        <ol className="mb-5 list-decimal space-y-2 pl-6 text-lg leading-relaxed text-text-primary/90">
          <li>{it.debrid.how1}</li>
          <li>{it.debrid.how2}</li>
          <li>{it.debrid.how3}</li>
          <li>{it.debrid.how4}</li>
        </ol>
        <Button icon={<ExternalLink className="h-5 w-5" />} onClick={() => openExternal(ALLDEBRID_KEYS_URL)}>
          {it.debrid.openSite}
        </Button>
      </div>
    </div>
  )
}
