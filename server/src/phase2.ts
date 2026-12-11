import { readFile, stat } from 'node:fs/promises'
import { extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { FastifyInstance, FastifyReply } from 'fastify'
import type { EventPublish } from './events'
import { HttpError, type Deps } from './http'
import { registerRpcRoutes } from './rpc'

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8'
}

const HASHED_ASSET = /(?:^|\/)assets\/|-[0-9a-zA-Z_-]{8,}\./

export function registerRpc(app: FastifyInstance, deps: Deps, publish?: EventPublish) {
  registerRpcRoutes(app, deps, publish)
}

async function tryFile(path: string): Promise<Buffer | null> {
  try {
    const info = await stat(path)
    if (!info.isFile()) return null
    return await readFile(path)
  } catch {
    return null
  }
}

function sendStatic(reply: FastifyReply, filePath: string, body: Buffer, cacheControl: string) {
  const type = MIME_TYPES[extname(filePath).toLowerCase()] ?? 'application/octet-stream'
  return reply.header('cache-control', cacheControl).type(type).send(body)
}

export function registerStaticFiles(app: FastifyInstance, options?: { webDist?: string }) {
  const distDir = resolve(options?.webDist ?? process.env['WEB_DIST'] ?? fileURLToPath(new URL('../out/web', import.meta.url)))
  const distPrefix = distDir.endsWith(sep) ? distDir : distDir + sep

  app.get('/*', async (request, reply) => {
    const rawPath = request.url.split('?', 1)[0]
    if (rawPath.includes('\0')) throw new HttpError(400)
    let pathname: string
    try { pathname = decodeURIComponent(rawPath) } catch { throw new HttpError(400) }
    if (pathname.includes('\0') || pathname === '/api' || pathname.startsWith('/api/') || pathname === '/admin-api' || pathname.startsWith('/admin-api/')) {
      throw new HttpError(404)
    }

    const rel = pathname.replace(/^\/+/, '')
    const candidate = resolve(distDir, rel || 'index.html')
    if (candidate !== distDir && !candidate.startsWith(distPrefix)) throw new HttpError(404)

    const direct = rel ? await tryFile(candidate) : null
    if (direct) {
      const isIndex = rel === 'index.html'
      const cache = isIndex ? 'no-cache' : HASHED_ASSET.test(rel) ? 'public, max-age=31536000, immutable' : 'public, max-age=3600'
      return sendStatic(reply, candidate, direct, cache)
    }

    // Missing static assets under /assets/ or with a file extension must 404 rather than fall back to HTML.
    if (rel.startsWith('assets/') || extname(rel)) throw new HttpError(404)

    const indexPath = join(distDir, 'index.html')
    const html = await tryFile(indexPath)
    if (!html) throw new HttpError(404)
    return sendStatic(reply, indexPath, html, 'no-cache')
  })
}
