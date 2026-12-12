import { randomUUID } from 'node:crypto'
import { generateSecret, generateURI } from 'otplib'
import { Pool } from 'pg'
import qr from 'qrcode-terminal'
import { env, secretsKey } from '../config'
import { migrate, transaction } from '../db'
import { encrypt, hashPassword, temporaryPassword, usernameSchema } from '../security'

async function main(username: string) {
  const key = secretsKey()
  const pool = new Pool({ connectionString: env('DATABASE_URL'), connectionTimeoutMillis: 10_000 })
  try {
    await migrate(pool, new URL('../../migrations/', import.meta.url))
    const password = temporaryPassword()
    const secret = generateSecret()
    const hash = await hashPassword(password)
    await transaction(pool, async tx => {
      // Serialize concurrent rotations, even for an admin that does not exist yet.
      await tx.query("SELECT pg_advisory_xact_lock(hashtext('lestreaming:create-admin'))")
      const { rows: [row] } = await tx.query<{ id: string }>('SELECT id FROM admins WHERE username=$1 FOR UPDATE', [username])
      const id = row?.id ?? randomUUID()
      const { iv, tag, ciphertext } = encrypt(key, `${id}|totp`, secret)
      await tx.query(`INSERT INTO admins (id,username,password_hash,totp_secret_encrypted) VALUES ($1,$2,$3,$4)
        ON CONFLICT (id) DO UPDATE SET password_hash=excluded.password_hash,totp_secret_encrypted=excluded.totp_secret_encrypted,last_totp_step=NULL`,
      [id, username, hash, Buffer.concat([iv, tag, ciphertext])])
      await tx.query('DELETE FROM admin_sessions WHERE admin_id=$1', [id])
    })
    const uri = generateURI({ issuer: 'LeStreaming Admin', label: username, secret })
    console.log(`Password: ${password}\nTOTP secret: ${secret}\n${uri}`)
    qr.generate(uri, { small: true })
  } finally { await pool.end() }
}

const username = usernameSchema.safeParse(process.argv[2])
if (!username.success || process.argv.length !== 3) {
  console.error('Usage: node dist/cli/create-admin.js <username>')
  process.exitCode = 1
} else {
  void main(username.data).catch(() => { console.error('Admin provisioning failed'); process.exitCode = 1 })
}
