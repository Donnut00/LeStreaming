import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { BarChart3, LogOut, Settings as SettingsIcon } from 'lucide-react'
import { it } from '@shared/i18n/it'
import type { SyncStatus } from '@shared/sync'
import { api, errorMessage } from '../lib/api'
import { useAsync } from '../hooks/useAsync'
import { toast } from '../store/toastStore'
import { markLogout } from './AuthGate'
import { Button } from './ui/Button'
import { useContextMenu } from './ui/ContextMenu'
import { Modal } from './ui/Modal'

const initials = (name: string): string =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('') || '?'

/** Discreet, never blocking: only shown when something is offline, queued or failing. */
function SyncPill(): JSX.Element | null {
  const [s, setS] = useState<SyncStatus | null>(null)
  useEffect(() => {
    api().syncGetStatus().then(setS, () => undefined)
    return api().on('sync:status', setS)
  }, [])
  if (!s || s.phase === 'local-only' || (s.phase === 'online' && s.pending === 0)) return null
  const label =
    s.phase === 'syncing'
      ? it.account.syncSyncing
      : s.phase === 'offline'
        ? s.pending > 0
          ? it.account.syncOfflinePending(s.pending)
          : it.account.syncOffline
        : s.phase === 'error'
          ? it.account.syncError
          : it.account.syncPending(s.pending)
  return (
    <span
      role="status"
      title={it.account.syncHelp}
      aria-label={`${label}. ${it.account.syncHelp}`}
      className="flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full border border-line bg-white/[0.06] px-3 py-1 text-sm text-ink-muted"
    >
      <span className="h-2 w-2 rounded-full bg-semantic-warn" aria-hidden="true" />
      {/* Narrow windows: dot only (full text stays in title/aria-label) so the nav never gets squeezed. */}
      <span className="hidden xl:inline">{label}</span>
    </span>
  )
}

export function AccountMenu(): JSX.Element | null {
  const navigate = useNavigate()
  const menu = useContextMenu()
  const btn = useRef<HTMLButtonElement>(null)
  const auth = useAsync(() => api().authGetState(), [], ['auth:changed'])
  const [pending, setPending] = useState<number | null>(null)
  const user = auth.data?.status === 'logged-in' ? auth.data.user : null
  if (!user) return null

  const logout = async (force?: boolean): Promise<void> => {
    try {
      markLogout()
      const r = await api().authLogout(force)
      if (!r.ok) setPending(r.pending)
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }
  const openMenu = (): void => {
    const r = btn.current!.getBoundingClientRect()
    menu.openAt(r.right - 240, r.bottom + 8, [
      {
        items: [
          { id: 'settings', label: it.account.settings, icon: <SettingsIcon />, onSelect: () => navigate('/settings') },
          { id: 'stats', label: it.account.stats, icon: <BarChart3 />, onSelect: () => navigate('/stats') },
          { id: 'logout', label: it.account.logout, icon: <LogOut />, onSelect: () => void logout() }
        ]
      }
    ])
  }
  return (
    <>
      <SyncPill />
      <button
        ref={btn}
        type="button"
        data-tour="nav-account"
        aria-haspopup="menu"
        aria-expanded={menu.isOpen}
        aria-label={it.account.menuLabel(user.displayName)}
        title={user.displayName}
        onClick={openMenu}
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-line-strong bg-white/[0.1] text-base font-bold text-ink-primary transition duration-150 ease-out hover:bg-white/[0.18]"
      >
        {initials(user.displayName)}
      </button>
      {menu.element}
      <Modal
        open={pending !== null}
        title={it.account.logoutTitle}
        onClose={() => setPending(null)}
        footer={
          <>
            <Button
              onClick={() => {
                setPending(null)
                void logout(true)
              }}
            >
              {it.account.logoutAnyway}
            </Button>
            <Button variant="primary" autoFocus onClick={() => setPending(null)}>
              {it.account.stay}
            </Button>
          </>
        }
      >
        <p className="text-lg">{it.account.logoutPending(pending ?? 0)}</p>
      </Modal>
    </>
  )
}
