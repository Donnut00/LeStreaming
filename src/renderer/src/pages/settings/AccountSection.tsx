import { useEffect, useRef, useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { it } from '@shared/i18n/it'
import { passwordChangeError } from '@shared/account'
import { api, errorMessage } from '../../lib/api'
import { useAsync } from '../../hooks/useAsync'
import { toast } from '../../store/toastStore'
import { Avatar } from '../../components/Avatar'
import { Button } from '../../components/ui/Button'
import { Field, FieldGroup, TextInput } from '../../components/ui/Field'
import { SectionTitle } from './SectionTitle'

const MAX_BYTES = 5 * 1024 * 1024
const TYPES = ['image/jpeg', 'image/png', 'image/webp']
const t = it.account

export async function loadAvatarPreview(
  file: File,
  canvas: HTMLCanvasElement,
  isCancelled: () => boolean,
  onInvalid: () => void
): Promise<void> {
  try {
    const img = await createImageBitmap(file)
    try {
      if (isCancelled()) return
      const side = Math.min(img.width, img.height)
      canvas.getContext('2d')?.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 256, 256)
    } finally {
      img.close()
    }
  } catch {
    if (!isCancelled()) onInvalid()
  }
}

function AvatarPicker(): JSX.Element {
  const auth = useAsync(() => api().authGetState(), [], ['auth:changed'])
  const user = auth.data?.status === 'logged-in' ? auth.data.user : null
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const canvas = useRef<HTMLCanvasElement>(null)

  // shortcut: preview is the centered square the server will also crop (no drag/zoom cropper), upgrade if users need to pick the area.
  useEffect(() => {
    if (!file || !canvas.current) return
    let cancelled = false
    void loadAvatarPreview(file, canvas.current, () => cancelled, () => {
      setFile(null)
      setError(t.avatarInvalid)
    })
    return () => { cancelled = true }
  }, [file])

  const choose = (f: File | undefined): void => {
    setError('')
    if (!f) return
    if (!TYPES.includes(f.type)) return setError(t.avatarInvalid)
    if (f.size > MAX_BYTES) return setError(t.avatarTooBig)
    setFile(f)
  }
  const run = async (action: () => Promise<{ ok: true } | { ok: false; error: string }>, done: string): Promise<void> => {
    setBusy(true)
    setError('')
    try {
      const r = await action()
      if (r.ok) { setFile(null); toast.success(done) } else setError(r.error)
    } catch (e) {
      setError(errorMessage(e))
    } finally { setBusy(false) }
  }
  if (!user) return <></>
  return (
    <Field label={t.avatarTitle} description={t.avatarHelp}>
      <div className="flex flex-wrap items-center gap-5">
        {file ? <canvas ref={canvas} width={256} height={256} aria-label={t.avatarPreview} className="h-24 w-24 rounded-full border border-line-strong" /> : <Avatar user={user} size={96} />}
        <div className="flex flex-wrap gap-3">
          <label className="inline-flex min-h-[44px] cursor-pointer items-center rounded-lg border border-line-strong bg-white/[0.08] px-4 py-2 text-base font-semibold text-ink-primary focus-within:ring-2 hover:bg-white/[0.14]">
            {t.avatarChoose}
            <input type="file" accept={TYPES.join(',')} className="sr-only" disabled={busy}
              onChange={(e) => { choose(e.target.files?.[0]); e.target.value = '' }} />
          </label>
          {file && (
            <Button variant="primary" loading={busy} onClick={() => void run(async () => api().accountSetAvatar(new Uint8Array(await file.arrayBuffer()), file.type), t.avatarSaved)}>
              {t.avatarSave}
            </Button>
          )}
          {(user.avatarVersion ?? 0) > 0 && !file && (
            <Button disabled={busy} onClick={() => void run(() => api().accountRemoveAvatar(), t.avatarRemoved)}>{t.avatarRemove}</Button>
          )}
        </div>
      </div>
      {error && <p role="alert" className="mt-3 text-base font-medium text-semantic-warn">{error}</p>}
    </Field>
  )
}

function PasswordForm(): JSX.Element {
  const [v, setV] = useState({ current: '', next: '', confirm: '' })
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement>): void => { setV({ ...v, [k]: e.target.value }); setDone(false) }

  const submit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    const invalid = passwordChangeError(v.current, v.next, v.confirm)
    setDone(false)
    if (invalid) return setError(invalid)
    setBusy(true)
    setError('')
    try {
      const r = await api().accountChangePassword(v.current, v.next, v.confirm)
      if (r.ok) { setV({ current: '', next: '', confirm: '' }); setDone(true) } else setError(r.error)
    } catch (err) {
      setError(errorMessage(err))
    } finally { setBusy(false) }
  }
  const type = show ? 'text' : 'password'
  return (
    <form onSubmit={(e) => void submit(e)} className="flex max-w-xl flex-col gap-4 rounded-xl border border-line bg-panel px-5 py-4">
      <h3 className="text-lg font-semibold text-ink-primary">{t.passwordTitle}</h3>
      {([['current', t.passwordCurrent, 'current-password'], ['next', t.passwordNew, 'new-password'], ['confirm', t.passwordConfirm, 'new-password']] as const).map(([k, label, ac]) => (
        <label key={k} className="flex flex-col gap-1.5 text-base font-medium text-ink-primary">
          {label}
          <TextInput type={type} autoComplete={ac} value={v[k]} onChange={set(k)} />
        </label>
      ))}
      <button type="button" aria-pressed={show} onClick={() => setShow(!show)}
        className="inline-flex min-h-[44px] items-center gap-2 self-start rounded-lg pr-3 text-base text-ink-muted hover:text-ink-primary">
        {show ? <EyeOff className="h-5 w-5" aria-hidden="true" /> : <Eye className="h-5 w-5" aria-hidden="true" />}
        {show ? t.hidePassword : t.showPassword}
      </button>
      {error && <p role="alert" className="text-base font-medium text-semantic-warn">{error}</p>}
      {done && <p role="status" className="text-base font-medium text-ink-primary">{t.passwordChanged}</p>}
      <Button type="submit" variant="primary" loading={busy} className="self-start">{t.passwordSubmit}</Button>
    </form>
  )
}

export function AccountSection(): JSX.Element {
  return (
    <div className="flex flex-col gap-6">
      <SectionTitle title={t.settingsAccount} intro={t.settingsAccountIntro} />
      <FieldGroup><AvatarPicker /></FieldGroup>
      <PasswordForm />
    </div>
  )
}
