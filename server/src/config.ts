import { parseTrustedProxyCidrs } from './security'

export interface Config {
  publicOrigin: string
  adminOrigin: string
  secretsKey: Buffer
  sessionPepper: string
  trustedProxyCidrs?: string[]
}

export function env(name: string) {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is required`)
  return value
}

export function secretsKey() {
  const value = env('SECRETS_KEY')
  const key = Buffer.from(value, 'base64')
  if (key.length !== 32 || key.toString('base64') !== value) throw new Error('SECRETS_KEY must be 32 bytes encoded as base64')
  return key
}

function origin(name: string) {
  const value = env(name)
  try {
    const url = new URL(value)
    if (url.protocol === 'https:' && url.origin === value) return url.origin
  } catch { /* Do not include an invalid environment value in logs. */ }
  throw new Error(`${name} must be a canonical HTTPS origin`)
}

export function configFromEnv(): Config {
  const publicOrigin = origin('PUBLIC_ORIGIN')
  const adminOrigin = origin('ADMIN_ORIGIN')
  if (publicOrigin === adminOrigin) throw new Error('PUBLIC_ORIGIN and ADMIN_ORIGIN must differ')
  return {
    publicOrigin,
    adminOrigin,
    secretsKey: secretsKey(),
    sessionPepper: env('SESSION_PEPPER'),
    trustedProxyCidrs: parseTrustedProxyCidrs(process.env.TRUSTED_PROXY_CIDRS)
  }
}
