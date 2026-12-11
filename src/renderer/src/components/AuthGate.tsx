import { useEffect, useRef, useState, type ReactNode } from 'react'
import { it } from '@shared/i18n/it'
import type { AuthState, LoginResult } from '@shared/account'
import { api } from '../lib/api'
import { LoginPage } from '../pages/LoginPage'
import { Button } from './ui/Button'
import { Modal } from './ui/Modal'

type Gate = 'unknown' | 'logged-out' | 'logged-in'

let logoutFlag = false
/** Called before a deliberate logout so the login page shows no "session ended" message. */
export const markLogout = (): void => {
  logoutFlag = true
}

/** Always-login gate: nothing of the app renders before the session is known. */
export function AuthGate({ children }: { children: ReactNode }): JSX.Element {
  const [gate, setGate] = useState<Gate>('unknown')
  const [notice, setNotice] = useState<string>()
  const [choice, setChoice] = useState(false)
  // True while the first-login choice is pending: the app must not open before it is answered.
  const choosing = useRef(false)
  const wasIn = useRef(false)

  useEffect(() => {
    const apply = (s: AuthState): void => {
      if (s.status === 'logged-in') {
        wasIn.current = true
        if (!choosing.current) setGate('logged-in')
      } else {
        setNotice(wasIn.current && !logoutFlag ? it.account.sessionEnded : undefined)
        logoutFlag = false
        wasIn.current = false
        choosing.current = false
        setChoice(false)
        setGate('logged-out')
      }
    }
    const off = api().on('auth:changed', apply)
    api().authGetState().then(apply, () => setGate('logged-out'))
    return off
  }, [])

  const loggedIn = (r: Extract<LoginResult, { ok: true }>): void => {
    wasIn.current = true
    if (r.hasLocalData) {
      choosing.current = true
      setChoice(true)
    } else setGate('logged-in')
  }
  const choose = async (c: 'upload-local' | 'use-account'): Promise<void> => {
    try {
      await api().authFirstLoginChoice(c)
    } finally {
      choosing.current = false
      setChoice(false)
      setGate('logged-in')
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
          open={choice}
          locked
          title={it.account.firstLoginTitle}
          onClose={() => undefined}
          footer={
            <div className="flex flex-wrap justify-end gap-3">
              <Button onClick={() => void choose('use-account')}>{it.account.firstLoginUseAccount}</Button>
              <Button variant="primary" onClick={() => void choose('upload-local')}>
                {it.account.firstLoginUpload}
              </Button>
            </div>
          }
        >
          <p className="text-lg">{it.account.firstLoginBody}</p>
        </Modal>
      </>
    )
  }
  return <>{children}</>
}
