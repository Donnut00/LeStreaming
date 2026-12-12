import { avatarInitial, type AccountUser } from '@shared/account'

/** Round profile picture, or the single initial when there is none. */
export function Avatar({ user, size }: { user: AccountUser; size: number }): JSX.Element {
  return user.avatarDataUrl ? (
    <img src={user.avatarDataUrl} alt="" style={{ width: size, height: size }} className="shrink-0 rounded-full object-cover" />
  ) : (
    <span aria-hidden="true" style={{ width: size, height: size, fontSize: size * 0.4 }} className="flex shrink-0 items-center justify-center rounded-full border border-line-strong bg-white/[0.1] font-bold text-ink-primary">
      {avatarInitial(user)}
    </span>
  )
}
