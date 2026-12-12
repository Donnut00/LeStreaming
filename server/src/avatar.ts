import type { FastifyInstance } from 'fastify'
import sharp from 'sharp'
import { userSession } from './auth'
import { HttpError, type Deps } from './http'
import { loginLimits } from './security'

const MAX_BYTES = 5 * 1024 * 1024
const TYPES = ['image/jpeg', 'image/png', 'image/webp']
const starts = (b: Buffer, sig: number[], at = 0) => sig.every((v, i) => b[at + i] === v)
// Trust the bytes, never the Content-Type/extension: SVG and HTML fail all three checks.
const realType = (b: Buffer) => starts(b, [0xff, 0xd8, 0xff]) || starts(b, [0x89, 0x50, 0x4e, 0x47]) ||
  (starts(b, [0x52, 0x49, 0x46, 0x46]) && starts(b, [0x57, 0x45, 0x42, 0x50], 8))

export function registerAvatar(app: FastifyInstance, deps: Deps) {
  const { db } = deps
  const limits = loginLimits(10, 1)

  void app.register(async avatarApp => {
    avatarApp.addContentTypeParser(TYPES, { parseAs: 'buffer', bodyLimit: MAX_BYTES }, (_request, body, done) => done(null, body))

    avatarApp.put('/api/account/avatar', async (request, reply) => {
      const session = await userSession(deps, request, reply)
      if (limits.rateLimited(session.user.id)) throw new HttpError(429)
      const input = request.body
      if (!Buffer.isBuffer(input) || !realType(input)) throw new HttpError(415)
      // sharp drops metadata (EXIF/GPS) by default; rotate() applies the orientation first.
      const webp = await sharp(input, { limitInputPixels: 64_000_000 }).rotate()
        .resize(256, 256, { fit: 'cover', position: 'centre' }).webp({ quality: 85 }).toBuffer().catch(() => null)
      if (!webp) throw new HttpError(400)
      const { rows: [row] } = await db.query<{ avatar_version: number }>(
        'UPDATE users SET avatar=$2, avatar_version=avatar_version+1 WHERE id=$1 RETURNING avatar_version', [session.user.id, webp])
      return { avatarVersion: row.avatar_version }
    })
  })

  app.delete('/api/account/avatar', async (request, reply) => {
    const session = await userSession(deps, request, reply)
    await db.query('UPDATE users SET avatar=NULL, avatar_version=avatar_version+1 WHERE id=$1 AND avatar IS NOT NULL', [session.user.id])
    return reply.code(204).send()
  })

  // Only ever the caller's own avatar: the id comes from the session, not the URL.
  app.get('/api/account/avatar', async (request, reply) => {
    const session = await userSession(deps, request, reply)
    const { rows: [row] } = await db.query<{ avatar: Buffer | null }>('SELECT avatar FROM users WHERE id=$1', [session.user.id])
    if (!row?.avatar) throw new HttpError(404)
    return reply.header('content-type', 'image/webp').header('cache-control', 'private, no-cache').send(row.avatar)
  })

  return limits.prune
}
