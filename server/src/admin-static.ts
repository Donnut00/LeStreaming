import { readFile } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import type { FastifyInstance } from 'fastify'

const types: Record<string, string> = { '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' }

export function registerAdminStatic(app: FastifyInstance, host: string, dir = process.env.ADMIN_DIST ?? resolve('../out/admin')) {
  const root = resolve(dir)
  const serve = async (url: string, reply: import('fastify').FastifyReply) => {
    const path = url.split('?')[0]
    if (path === '/admin-api' || path.startsWith('/admin-api/') || path === '/api' || path.startsWith('/api/')) return reply.code(404).send()
    const extension = extname(path)
    const file = extension ? resolve(root, `.${path}`) : resolve(root, 'index.html')
    if (!file.startsWith(root + sep)) return reply.code(404).send()
    try {
      const content = await readFile(file)
      return reply.header('content-security-policy', "default-src 'self'; frame-ancestors 'none'")
        .header('cache-control', 'no-cache').type(extension ? (types[extension] ?? 'application/octet-stream') : 'text/html; charset=utf-8').send(content)
    } catch { return reply.code(404).send() }
  }
  app.get('/', { constraints: { host } }, (request, reply) => serve(request.url, reply))
  app.get('/*', { constraints: { host } }, (request, reply) => serve(request.url, reply))
}
