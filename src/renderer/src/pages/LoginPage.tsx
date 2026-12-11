import { useState, type FormEvent } from 'react'
import { Eye, EyeOff, Play } from 'lucide-react'
import { it } from '@shared/i18n/it'
import type { LoginResult } from '@shared/account'
import { api, errorMessage } from '../lib/api'
import { Button } from '../components/ui/Button'
import { TextInput } from '../components/ui/Field'

type Ok = Extract<LoginResult, { ok: true }>

export function LoginPage({ notice, onLoggedIn }: { notice?: string; onLoggedIn: (r: Ok) => void }): JSX.Element {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    if (!username.trim() || !password) return setError(it.account.missingFields)
    setBusy(true)
    setError(null)
    try {
      const r = await api().authLogin({ username: username.trim(), password })
      if (r.ok) onLoggedIn(r)
      else setError(it.account.errors[r.error])
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas p-6 text-ink-primary">
      <form onSubmit={submit} className="w-full max-w-md space-y-5 rounded-xl border border-line bg-panel p-8" noValidate>
        <div className="flex items-center justify-center gap-3 font-display text-2xl font-bold tracking-tight">
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand text-brand-ink" aria-hidden="true">
            <Play className="ml-0.5 h-5 w-5 fill-current" />
          </span>
          <span translate="no">{it.appName}</span>
        </div>
        <h1 className="text-center font-display text-xl font-semibold">{it.account.loginTitle}</h1>
        {notice && !error && (
          <p role="status" className="rounded-lg bg-white/[0.06] p-3 text-center text-base text-ink-muted">
            {notice}
          </p>
        )}
        <label className="block space-y-1.5">
          <span className="text-base font-medium">{it.account.username}</span>
          <TextInput
            name="username"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            autoFocus
            className="!min-h-[52px]"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
          />
        </label>
        <label className="block space-y-1.5">
          <span className="text-base font-medium">{it.account.password}</span>
          <div className="relative">
            <TextInput
              name="password"
              type={show ? 'text' : 'password'}
              autoComplete="current-password"
              className="!min-h-[52px] pr-14"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <button
              type="button"
              onClick={() => setShow((v) => !v)}
              aria-label={show ? it.account.hidePassword : it.account.showPassword}
              aria-pressed={show}
              className="absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg text-ink-muted hover:bg-white/[0.08] hover:text-ink-primary"
            >
              {show ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
            </button>
          </div>
        </label>
        <div aria-live="polite">
          {error && (
            <p role="alert" className="rounded-lg border border-semantic-danger/40 p-3 text-base text-semantic-danger">
              {error}
            </p>
          )}
        </div>
        <Button type="submit" variant="primary" size="lg" loading={busy} className="w-full">
          {busy ? it.account.loggingIn : it.account.login}
        </Button>
        <p className="text-center text-sm text-ink-muted">{it.account.adminNote}</p>
      </form>
    </div>
  )
}
