import type { TorrentioConfig } from '@shared/types'

export const TORRENTIO_ORIGIN = 'https://torrentio.strem.fun'
export const TORRENTIO_ID = 'com.stremio.torrentio.addon'
const sorts = ['quality', 'qualitysize', 'seeders', 'size'] as const
const sizePattern = /^\d+(?:\.\d+)?(?:TB|GB|MB)?(?:,\d+(?:\.\d+)?(?:TB|GB|MB)?)?$/i
const listKeys = { providers: 'providers', languages: 'language', qualityfilter: 'qualityfilter', debridoptions: 'debridoptions' } as const
const validItem = (value: string): boolean => /^[\w-]+$/.test(value)

export function buildTorrentioManifestUrl(config: TorrentioConfig, key: string | null, options?: { includeUncached?: boolean }): string {
  const pairs: string[] = []
  const add = (name: string, value: string): void => { pairs.push(`${name}=${value}`) }
  const list = (name: keyof typeof listKeys): void => {
    const raw = name === 'debridoptions' && options?.includeUncached
      ? config[name].filter((value) => value !== 'nodownloadlinks')
      : config[name]
    const values = raw.filter(validItem)
    if (values.length) add(listKeys[name], values.join(','))
  }
  list('providers')
  if (config.sort !== 'quality' && sorts.includes(config.sort)) add('sort', config.sort)
  list('languages')
  list('qualityfilter')
  for (const name of ['limit', 'minseeders'] as const) {
    const value = config[name]
    if (value !== undefined && Number.isSafeInteger(value) && value > 0) add(name, String(value))
  }
  if (config.sizefilter && sizePattern.test(config.sizefilter)) add('sizefilter', config.sizefilter)
  list('debridoptions')
  if (key) {
    if (!validItem(key)) throw new Error('Formato della chiave AllDebrid non valido')
    add('alldebrid', key)
  }
  return `${TORRENTIO_ORIGIN}${pairs.length ? `/${pairs.join('|')}` : ''}/manifest.json`
}

export function parseTorrentioUrl(input: string): TorrentioConfig | null {
  try {
    const url = new URL(input.replace(/^stremio:\/\//i, 'https://'))
    if (url.origin !== TORRENTIO_ORIGIN || url.username || url.password) return null
    const match = /^\/(?:([^/]+)\/)?manifest\.json$/.exec(url.pathname)
    if (!match) return null
    const pairs = new Map((match[1] ? decodeURIComponent(match[1]) : '').split('|').flatMap((pair): [string, string][] => {
      const [name, value, ...rest] = pair.split('=')
      return value && !rest.length ? [[name, value]] : []
    }))
    const list = (name: keyof typeof listKeys): string[] => (pairs.get(listKeys[name]) ?? '').split(',').filter(validItem)
    const sort = sorts.find((value) => value === pairs.get('sort')) ?? 'quality'
    const positive = (name: string): number | undefined => {
      const value = pairs.get(name)
      return value && /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : undefined
    }
    const size = pairs.get('sizefilter')
    return { providers: list('providers'), sort, languages: list('languages'), qualityfilter: list('qualityfilter'), limit: positive('limit'), minseeders: positive('minseeders'), sizefilter: size && sizePattern.test(size) ? size : undefined, debridoptions: list('debridoptions') }
  } catch {
    return null
  }
}

/** The AllDebrid key the user typed into the official configurator page, if any (never part of TorrentioConfig). */
export function parseTorrentioKey(input: string): string | null {
  try {
    const url = new URL(input.replace(/^stremio:\/\//i, 'https://'))
    if (url.origin !== TORRENTIO_ORIGIN || url.username || url.password) return null
    const segment = /^\/(?:([^/]+)\/)?manifest\.json$/.exec(url.pathname)?.[1]
    const key = segment && decodeURIComponent(segment).split('|').map((pair) => pair.split('=')).find(([name, , ...rest]) => name === 'alldebrid' && !rest.length)?.[1]
    return key && validItem(key) ? key : null
  } catch {
    return null
  }
}
