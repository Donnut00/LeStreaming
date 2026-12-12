import { useEffect, useRef, useState, type ReactNode } from 'react'
import { it } from '@shared/i18n/it'
import type { AuthState, FirstLoginChoice, LoginResult } from '@shared/account'
import { api } from '../lib/api'
import { LoginPage } from '../pages/LoginPage'
import { Button } from './ui/Button'
import { Modal } from './ui/Modal'

type Gate = 'unknown' | 'logged-out' | 'logged-in'
type Choice = 'first' | 'switch'

function pendingChoice(state: object): Choice | undefined {
  if (!('pendingChoice' in state)) return
  if (state.pendingChoice === 'first' || state.pendingChoice === 'switch') return state.pendingChoice
}

let logoutFlag = false
/** Called before a deliberate logout so the login page shows no "session ended" message. */
export const markLogout = (): void => {
  logoutFlag = true
}

/** Always-login gate: nothing of the app renders before the session is known. */
export function AuthGate({ children }: { children: ReactNode }): JSX.Element {
  const [gate, setGate] = useState<Gate>('unknown')
  const [notice, setNotice] = useState<string>()
  const [choice, setChoice] = useState<Choice>()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const wasIn = useRef(false)

  useEffect(() => {
    const apply = (s: AuthState): void => {
      if (s.status === 'logged-in') {
        wasIn.current = true
        const pending = pendingChoice(s)
        setChoice(pending)
        setGate(pending ? 'logged-out' : 'logged-in')
      } else {
        setNotice(wasIn.current && !logoutFlag ? it.account.sessionEnded : undefined)
        logoutFlag = false
        wasIn.current = false
        setChoice(undefined)
        setGate('logged-out')
      }
    }
    const off = api().on('auth:changed', apply)
    api().authGetState().then(apply, () => setGate('logged-out'))
    return off
  }, [])

  const loggedIn = (r: Extract<LoginResult, { ok: true }>): void => {
    wasIn.current = true
    const pending = pendingChoice(r) ?? (r.hasLocalData ? 'first' : undefined)
    setFailed(false)
    setChoice(pending)
    setGate(pending ? 'logged-out' : 'logged-in')
  }

  const choose = async (c: FirstLoginChoice): Promise<void> => {
    if (busy) return
    setBusy(true)
    setFailed(false)
    try {
      await api().authFirstLoginChoice(c)
      setChoice(undefined)
      setGate('logged-in')
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  if (gate === 'unknown') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas text-ink-muted" role="status">
        {it.account.loading}
      </div>
    )
  }
  if (gate === 'logged-out' || choice) {
    return (
      <>
        <LoginPage notice={notice} onLoggedIn={loggedIn} />
        <Modal
          open={!!choice}
          locked
          title={choice === 'switch' ? it.account.switchAccountTitle : it.account.firstLoginTitle}
          onClose={() => undefined}
          footer={
            <div className="flex flex-wrap justify-end gap-3">
              {choice === 'switch' && (
                <Button disabled={busy} onClick={() => setChoice(undefined)}>{it.account.switchAccountCancel}</Button>
              )}
              <Button variant="danger" disabled={busy} onClick={() => void choose('use-account')}>
                {choice === 'switch' ? it.account.switchAccountConfirm : it.account.firstLoginUseAccount}
              </Button>
              {choice === 'first' && (
                <Button variant="primary" disabled={busy} onClick={() => void choose('upload-local')}>
                  {it.account.firstLoginUpload}
                </Button>
              )}
            </div>
          }
        >
          <p className="text-lg">{choice === 'switch' ? it.account.switchAccountBody : it.account.firstLoginBody}</p>
          <p className="mt-3 text-lg">{it.account.firstLoginDiscardWarning}</p>
          {busy && <p className="mt-3" role="status">{it.account.loading}</p>}
          {failed && <p className="mt-3 text-semantic-danger" role="alert">{it.account.firstLoginFailed}</p>}
        </Modal>
      </>
    )
  }
  return <>{children}</>
}
