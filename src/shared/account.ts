/** Account/auth contract shared by desktop, web renderer and server. See docs/ARCHITECTURE-accounts.md. */

export interface AccountUser {
  id: string
  username: string
  /** Initials/colour are derived in the UI; no avatar upload. */
  displayName: string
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
