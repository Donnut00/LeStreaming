/** Account/auth contract shared by desktop, web renderer and server. See docs/ARCHITECTURE-accounts.md. */

export interface AccountUser {
  id: string
  username: string
  displayName: string
  /** 0/absent = no custom avatar; bumped by the server on every change. */
  avatarVersion?: number
  /** Desktop main fills this from its offline cache (never a token); the server never sends it. */
  avatarDataUrl?: string
}

/** Single uppercase letter shown when there is no avatar image: nickname first, else username. */
export function avatarInitial(user: Pick<AccountUser, 'displayName' | 'username'>): string {
  const name = user.displayName.trim() || user.username.trim()
  return (Array.from(name)[0] ?? '?').toLocaleUpperCase('it')
}

/** Result of an online-only account action (avatar, password). `error` is Italian UI text. */
export type AccountActionResult = { ok: true } | { ok: false; error: string }

/** Client-side password-change checks (first failing rule), shared by renderer and main. */
export function passwordChangeError(current: string, next: string, confirm: string): string | null {
  if (!current) return 'Scrivi la password attuale'
  if (next.length < 6) return 'Almeno 6 caratteri'
  if (next !== confirm) return 'Le password non coincidono'
  if (next === current) return 'La nuova password deve essere diversa da quella attuale'
  return null
}

export type AuthState =
  | { status: 'logged-out' }
  /** offline = last session restored from disk while the server is unreachable. */
  | { status: 'logged-in'; user: AccountUser; offline: boolean }

export interface LoginInput {
  username: string
  password: string
}

/** Result of a login attempt. Errors are generic on purpose (never reveal whether the user exists). */
export type LoginResult =
  | { ok: true; user: AccountUser; hasLocalData: boolean; accountIsEmpty: boolean }
  | { ok: false; error: 'invalid-credentials' | 'locked' | 'server-unreachable' | 'disabled' }

/** What to do with this PC's existing local data at the first login. */
export type FirstLoginChoice = 'upload-local' | 'use-account'

/** Logout is refused (warn first) when unsynced changes exist, unless force=true. */
export type LogoutResult = { ok: true } | { ok: false; pending: number }

export const DEFAULT_API_URL = 'https://bunker.arsenale.uk/api'
