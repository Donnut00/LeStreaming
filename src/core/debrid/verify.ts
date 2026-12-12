import type { DebridVerifyResult } from '@shared/types'
import { record, text } from '../streams/labels'

export const missingKey = 'Chiave AllDebrid mancante: inseriscila in Impostazioni > Account debrid'

export async function verifyAllDebrid(key: string | null, fetcher: typeof fetch = fetch): Promise<DebridVerifyResult> {
  if (!key?.trim()) return { ok: false, error: missingKey }
  try {
    const response = await fetcher('https://api.alldebrid.com/v4/user?agent=lestreaming', {
      headers: { Authorization: `Bearer ${key.trim()}` }, redirect: 'error', signal: AbortSignal.timeout(8_000)
    })
    const body = record(await response.json())
    const user = record(record(body?.data)?.user)
    const username = text(user?.username)
    const isPremium = user?.isPremium
    if (response.ok && body?.status === 'success' && username && typeof isPremium === 'boolean') {
      const timestamp = typeof user?.premiumUntil === 'string' || typeof user?.premiumUntil === 'number' ? Number(user.premiumUntil) : 0
      return { ok: true, username, isPremium, premiumUntil: Number.isSafeInteger(timestamp) && timestamp > 0 ? timestamp * 1000 : undefined }
    }
    const code = record(body?.error)?.code
    if (code === 'AUTH_BLOCKED' || code === 'AUTH_USER_VERIFICATION_NEEDED') return { ok: false, error: 'Controlla la tua email per autorizzare l’accesso ad AllDebrid' }
    if (code === 'AUTH_BAD_APIKEY' || response.status === 401) return { ok: false, error: 'Chiave AllDebrid non valida' }
  } catch { /* do not expose upstream errors */ }
  return { ok: false, error: 'Impossibile verificare la chiave AllDebrid' }
}
