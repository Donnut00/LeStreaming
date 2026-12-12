import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { Button } from '../renderer/src/components/ui/Button'
import './style.css'
import { generatePassword } from './password'

type User = { id: string; username: string; displayName: string; disabled: boolean; createdAt: string; lastLoginAt?: string }
type Session = { id: string; client: string; deviceName: string | null; ip: string | null; lastSeenAt: string }
type Entry = { id: string; at: string; usernameAttempted: string; actorKind: string; ip: string | null; action: string; success: boolean }
type Modal = { kind: 'new' | 'password' | 'delete' | 'sessions' | 'reset' | 'disable'; user?: User; password?: string } | null
const date = (value?: string | null) => value ? new Date(value).toLocaleString('it-IT') : '—'

function Dialog({ children, close }: { children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  return <dialog ref={ref} onCancel={e => { e.preventDefault(); close() }} aria-labelledby="dialog-title">{children}</dialog>
}

function App() {
  const [auth, setAuth] = useState<'loading' | 'out' | 'in'>('loading')
  const [error, setError] = useState('')
  const [users, setUsers] = useState<User[]>([])
  const [entries, setEntries] = useState<Entry[]>([])
  const [sessions, setSessions] = useState<Session[]>([])
  const [page, setPage] = useState<'users' | 'log'>('users')
  const [offset, setOffset] = useState(0)
  const [modal, setModal] = useState<Modal>(null)
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState('')
  const [copied, setCopied] = useState(false)
  const [newPassword, setNewPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  async function api<T>(path: string, method = 'GET', body?: object): Promise<T> {
    const response = await fetch('/admin-api' + path, { method, credentials: 'same-origin', headers: { 'X-LeStreaming': '1', ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) })
    if (!response.ok) {
      if (response.status === 401 && path !== '/login') { setAuth('out'); setModal(null); setNewPassword(''); setShowPassword(false); setUsers([]); setEntries([]); setSessions([]) }
      throw new Error('request failed')
    }
    return response.status === 204 ? undefined as T : response.json() as Promise<T>
  }
  async function run(action: () => Promise<void>, message = 'Operazione non riuscita. Riprova.') {
    setError(''); setBusy(true)
    try { await action() } catch { setError(message) } finally { setBusy(false) }
  }
  const loadUsers = async () => setUsers(await api<User[]>('/users'))
  const loadSessions = async (id: string) => setSessions(await api<Session[]>(`/users/${encodeURIComponent(id)}/sessions`))
  useEffect(() => { void api('/me').then(() => setAuth('in')).catch(() => setAuth('out')) }, [])
  useEffect(() => { if (auth === 'in') void run(async () => { if (page === 'users') setUsers(await api<User[]>('/users')); else { setEntries(await api<Entry[]>('/access-log?limit=500')); setOffset(0) } }) }, [auth, page])
  const close = () => { setModal(null); setError(''); setConfirm(''); setCopied(false); setNewPassword(''); setShowPassword(false) }
  const submitLogin = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const data = new FormData(e.currentTarget); void run(async () => { await api('/login', 'POST', { username: data.get('username'), password: data.get('password'), totp: data.get('totp') }); setAuth('in') }, 'Accesso non riuscito') }
  const create = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const data = new FormData(e.currentTarget); const password = newPassword; void run(async () => { const result = await api<{ user: User }>('/users', 'POST', { username: data.get('username'), password, displayName: data.get('displayName') }); setNewPassword(''); setShowPassword(false); setCopied(false); setModal({ kind: 'password', user: result.user, password }); await loadUsers() }) }
  const action = (user: User, suffix: string) => run(async () => { await api(`/users/${encodeURIComponent(user.id)}/${suffix}`, 'POST'); close(); await loadUsers() })
  if (auth === 'loading') return <main className="login">Caricamento…</main>
  if (auth === 'out') return <main className="login"><strong>LeStreaming</strong><h1>Accesso amministratore</h1><p>Inserisci le tue credenziali e il codice di sicurezza.</p><form onSubmit={submitLogin}><label>Nome utente<input name="username" autoComplete="username" spellCheck={false} required /></label><label>Password<input name="password" type="password" autoComplete="current-password" required /></label><label>Codice a 6 cifre<input name="totp" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required /></label><p className="error" role="alert">{error}</p><Button variant="primary" type="submit" disabled={busy}>Accedi</Button></form></main>
  return <><header><div className="shell"><strong>LeStreaming / Amministrazione</strong><nav aria-label="Sezioni"><Button variant={page === 'users' ? 'primary' : 'ghost'} onClick={() => setPage('users')}>Utenti</Button><Button variant={page === 'log' ? 'primary' : 'ghost'} onClick={() => setPage('log')}>Registro accessi</Button><Button variant="ghost" onClick={() => void run(async () => { await api('/logout', 'POST'); setAuth('out'); setUsers([]); setEntries([]) })}>Esci</Button></nav></div></header><main className="shell"><div className="heading"><div><h1>{page === 'users' ? 'Utenti' : 'Registro accessi'}</h1><p>{page === 'users' ? 'Gestisci gli account e le sessioni attive.' : 'Ultimi accessi e tentativi registrati.'}</p></div>{page === 'users' && <Button variant="primary" onClick={() => setModal({ kind: 'new' })}>Nuovo account</Button>}</div><p className="error" role="alert">{!modal && error}</p>
  {page === 'users' ? <div className="table-wrap"><table><thead><tr><th>Nome utente</th><th>Nome</th><th>Stato</th><th>Creato</th><th>Ultimo accesso</th><th>Azioni</th></tr></thead><tbody>{users.map(user => <tr key={user.id}><td>{user.username}</td><td>{user.displayName}</td><td className={user.disabled ? '' : 'good'}>{user.disabled ? 'Disattivato' : 'Attivo'}</td><td>{date(user.createdAt)}</td><td>{date(user.lastLoginAt)}</td><td><div className="actions"><Button onClick={() => setModal({ kind:'reset', user })}>Reimposta password</Button><Button onClick={() => setModal({ kind:'disable', user })}>{user.disabled ? 'Riattiva' : 'Disattiva'}</Button><Button onClick={() => { setSessions([]); setModal({ kind:'sessions', user }); void run(() => loadSessions(user.id)) }}>Sessioni</Button><Button variant="danger" onClick={() => setModal({ kind:'delete', user })}>Elimina</Button></div></td></tr>)}</tbody></table>{users.length === 0 && <p style={{padding:'0 16px'}}>Nessun account presente.</p>}</div> : <><div className="table-wrap"><table><thead><tr><th>Data</th><th>Utente</th><th>Tipo</th><th>Indirizzo IP</th><th>Azione</th><th>Esito</th></tr></thead><tbody>{entries.slice(offset, offset + 25).map(entry => <tr key={entry.id}><td>{date(entry.at)}</td><td>{entry.usernameAttempted || '—'}</td><td>{entry.actorKind}</td><td>{entry.ip || '—'}</td><td>{entry.action}</td><td>{entry.success ? 'Riuscito' : 'Non riuscito'}</td></tr>)}</tbody></table>{!entries.length && <p style={{padding:'0 16px'}}>Nessuna voce presente.</p>}</div><div className="pager"><Button disabled={offset === 0} onClick={() => setOffset(offset - 25)}>Precedente</Button><span>Pagina {offset / 25 + 1}</span><Button disabled={offset + 25 >= entries.length} onClick={() => setOffset(offset + 25)}>Successiva</Button></div><p>Mostrate al massimo le ultime 500 voci.</p></>}
  </main>{modal && <Dialog close={close}><h2 id="dialog-title">{modal.kind === 'new' ? 'Nuovo account' : modal.kind === 'password' ? 'Password temporanea' : modal.kind === 'delete' ? 'Elimina account' : modal.kind === 'sessions' ? `Sessioni di ${modal.user?.username}` : modal.kind === 'reset' ? 'Reimposta password' : modal.user?.disabled ? 'Riattiva account' : 'Disattiva account'}</h2><p className="error" role="alert">{error}</p>
  {modal.kind === 'new' && <form onSubmit={create}><label>Username<input name="username" pattern="[A-Za-z0-9._-]{1,64}" autoComplete="off" required /></label><label>Password<input name="password" type={showPassword ? 'text' : 'password'} minLength={6} maxLength={256} autoComplete="new-password" value={newPassword} onChange={e => { setNewPassword(e.target.value); setCopied(false) }} required /></label><div className="dialog-actions"><Button type="button" onClick={() => { setNewPassword(generatePassword()); setCopied(false) }}>Genera password</Button><Button type="button" onClick={() => setShowPassword(!showPassword)}>{showPassword ? 'Nascondi' : 'Mostra'}</Button><Button type="button" disabled={!newPassword} onClick={() => void run(async () => { await navigator.clipboard.writeText(newPassword); setCopied(true) })}>{copied ? 'Copiata' : 'Copia'}</Button></div><label>Nickname (facoltativo)<input name="displayName" maxLength={120} autoComplete="off" placeholder="Se vuoto si usa lo username" /></label><div className="dialog-actions"><Button variant="primary" type="submit" disabled={busy}>Crea account</Button><Button type="button" onClick={close}>Annulla</Button></div></form>}
  {modal.kind === 'password' && <>{modal.user && <p>Username: <strong>{modal.user.username}</strong></p>}<p>Salvala ora: non sarà più visibile</p><div className="password">{modal.password}</div><div className="dialog-actions"><Button onClick={() => void run(async () => { await navigator.clipboard.writeText(modal.password ?? ''); setCopied(true) })}>{copied ? 'Copiata' : 'Copia'}</Button><Button variant="primary" onClick={close}>Chiudi</Button></div></>}
  {modal.kind === 'delete' && modal.user && <><p>Questa operazione elimina definitivamente l'account e i suoi dati. Scrivi <strong>{modal.user.username}</strong> per confermare.</p><label>Nome utente<input value={confirm} onChange={e => setConfirm(e.target.value)} autoComplete="off" /></label><div className="dialog-actions"><Button variant="danger" disabled={busy || confirm !== modal.user.username} onClick={() => void run(async () => { await api(`/users/${encodeURIComponent(modal.user!.id)}`, 'DELETE', { confirm }); close(); await loadUsers() })}>Elimina definitivamente</Button><Button onClick={close}>Annulla</Button></div></>}
  {modal.kind === 'reset' && modal.user && <><p>La vecchia password non funzionerà più e tutte le sessioni saranno chiuse.</p><div className="dialog-actions"><Button variant="danger" disabled={busy} onClick={() => void run(async () => { const result = await api<{temporaryPassword:string}>(`/users/${encodeURIComponent(modal.user!.id)}/reset-password`, 'POST'); setModal({ kind:'password', password:result.temporaryPassword }) })}>Reimposta password</Button><Button onClick={close}>Annulla</Button></div></>}
  {modal.kind === 'disable' && modal.user && <><p>{modal.user.disabled ? 'Riattivare questo account?' : 'Disattivare questo account? Le sessioni attive saranno chiuse.'}</p><div className="dialog-actions"><Button variant="primary" disabled={busy} onClick={() => void action(modal.user!, modal.user!.disabled ? 'enable' : 'disable')}>Conferma</Button><Button onClick={close}>Annulla</Button></div></>}
  {modal.kind === 'sessions' && modal.user && <><p>Dispositivi attualmente collegati.</p>{sessions.length === 0 ? <p>Nessuna sessione attiva.</p> : sessions.map(s => <div key={s.id}><p><strong>{s.deviceName || 'Dispositivo'}</strong> · {s.client} · {s.ip || 'IP non disponibile'}<br />Ultima attività: {date(s.lastSeenAt)}</p><Button disabled={busy} onClick={() => void run(async () => { await api(`/users/${encodeURIComponent(modal.user!.id)}/sessions/${encodeURIComponent(s.id)}`, 'DELETE'); await loadSessions(modal.user!.id) })}>Revoca sessione</Button></div>)}<div className="dialog-actions">{sessions.length > 0 && <Button variant="danger" disabled={busy} onClick={() => { if (window.confirm('Revocare tutte le sessioni?')) void run(async () => { for (const s of sessions) await api(`/users/${encodeURIComponent(modal.user!.id)}/sessions/${encodeURIComponent(s.id)}`, 'DELETE'); await loadSessions(modal.user!.id) }) }}>Revoca tutte</Button>}<Button onClick={close}>Chiudi</Button></div></>}
  </Dialog>}</>
}

createRoot(document.getElementById('root')!).render(<App />)
