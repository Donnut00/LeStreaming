import { useCallback, useEffect, useRef, useState } from 'react'
import { CheckCircle2, ExternalLink } from 'lucide-react'
import { it } from '@shared/i18n/it'
import type { TraktDeviceCode } from '@shared/types'
import { api, errorMessage, openExternal } from '../../lib/api'
import { useSettings } from '../../store/settingsStore'
import { useSettingSaver } from '../../hooks/useSettingSaver'
import { toast } from '../../store/toastStore'
import { Button } from '../../components/ui/Button'
import { TextInput } from '../../components/ui/Field'
import { SectionTitle } from './SectionTitle'

type Flow = { kind: 'idle' } | { kind: 'waiting'; code: TraktDeviceCode } | { kind: 'failed'; message: string }

export function TraktPage(): JSX.Element {
  const savedId = useSettings((s) => s.settings.keys.traktClientId) ?? ''
  const save = useSettingSaver()
  const [clientId, setClientId] = useState(savedId)
  const [connected, setConnected] = useState(false)
  const [username, setUsername] = useState<string | undefined>()
  const [flow, setFlow] = useState<Flow>({ kind: 'idle' })
  const cancelled = useRef(false)

  useEffect(() => {
    cancelled.current = false
    api().secretsHas('trakt:accessToken').then((s) => setConnected(s.exists)).catch(() => undefined)
    return () => {
      cancelled.current = true
    }
  }, [])

  const poll = useCallback(async (code: TraktDeviceCode): Promise<void> => {
    const deadline = Date.now() + code.expiresIn * 1000
    while (!cancelled.current && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, Math.max(1, code.interval) * 1000))
      if (cancelled.current) return
      try {
        const r = await api().traktDeviceLoginPoll(code.deviceCode)
        if (r.status === 'authorized') {
          setUsername(r.username)
          setConnected(true)
          setFlow({ kind: 'idle' })
          toast.success(it.trakt.connected)
          return
        }
        if (r.status === 'denied') return setFlow({ kind: 'failed', message: it.trakt.denied })
        if (r.status === 'expired') return setFlow({ kind: 'failed', message: it.trakt.expired })
      } catch (e) {
        return setFlow({ kind: 'failed', message: errorMessage(e) })
      }
    }
    if (!cancelled.current) setFlow({ kind: 'failed', message: it.trakt.expired })
  }, [])

  const connect = async (): Promise<void> => {
    if (!(savedId || clientId.trim())) {
      toast.error(it.trakt.needId)
      return
    }
    try {
      if (clientId.trim() !== savedId) await save({ keys: { traktClientId: clientId.trim() } }, true)
      const code = await api().traktDeviceLoginStart()
      setFlow({ kind: 'waiting', code })
      void poll(code)
    } catch (e) {
      setFlow({ kind: 'failed', message: errorMessage(e) })
    }
  }

  const disconnect = async (): Promise<void> => {
    try {
      await api().traktDeviceLoginLogout()
      setConnected(false)
      setUsername(undefined)
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <SectionTitle back title={it.trakt.title} intro={it.trakt.intro} />

      <div className="rounded-2xl bg-surface p-6">
        <label htmlFor="trakt-id" className="mb-1 block text-xl font-semibold">{it.trakt.clientId}</label>
        <p className="mb-4 text-base text-text-muted">{it.trakt.clientIdHelp}</p>
        <div className="flex flex-wrap gap-3">
          <div className="min-w-[18rem] flex-1">
            <TextInput id="trakt-id" value={clientId} onChange={(e) => setClientId(e.target.value)} autoComplete="off" />
          </div>
          <Button size="lg" variant="primary" disabled={clientId.trim() === savedId} onClick={() => void save({ keys: { traktClientId: clientId.trim() } })}>
            {it.trakt.saveId}
          </Button>
        </div>
      </div>

      <div className="rounded-2xl bg-surface p-6">
        {connected && flow.kind === 'idle' ? (
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3 text-xl font-semibold text-good">
              <CheckCircle2 className="h-7 w-7" /> {username ? it.trakt.connectedAs(username) : it.trakt.connected}
            </div>
            <Button variant="danger" onClick={() => void disconnect()}>{it.trakt.disconnect}</Button>
          </div>
        ) : flow.kind === 'waiting' ? (
          <div className="flex flex-col gap-5">
            <h3 className="text-2xl font-bold">{it.trakt.stepTitle}</h3>
            <div>
              <div className="mb-2 text-lg">{it.trakt.step1}</div>
              <div className="flex flex-wrap items-center gap-4">
                <span className="break-all text-2xl font-bold text-sky-300">{flow.code.verificationUrl}</span>
                <Button icon={<ExternalLink className="h-5 w-5" />} onClick={() => openExternal(flow.code.verificationUrl)}>{it.trakt.openUrl}</Button>
              </div>
            </div>
            <div>
              <div className="mb-2 text-lg">{it.trakt.step2}</div>
              <div className="inline-block rounded-2xl bg-white px-8 py-4 font-mono text-5xl font-extrabold tracking-[0.3em] text-black">{flow.code.userCode}</div>
            </div>
            <div className="flex items-center gap-3 text-lg text-text-muted" role="status">
              <span className="h-5 w-5 animate-spin rounded-full border-2 border-white/30 border-t-white" /> {it.trakt.waiting}
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-start gap-4">
            {flow.kind === 'failed' && <div className="rounded-xl bg-red-500/15 p-4 text-lg text-red-200">{flow.message}</div>}
            <Button size="lg" variant="primary" onClick={() => void connect()}>{it.trakt.connect}</Button>
          </div>
        )}
      </div>
    </div>
  )
}
