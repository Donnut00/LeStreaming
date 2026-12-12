import type { InstalledAddon, StremioManifest } from '@shared/types'
import type { AddonRegistryService, AddonResource } from '../services'
import { createJsonStore, type JsonStore } from '../store/jsonStore'
import type { SecretCrypto } from '../store/secrets'
import { manifestUrl } from './client'
import { seeds } from './manifests'
import { orderByIds } from './order'

export type RegistryDeps = {
  fetchManifest(url: string, name?: string): Promise<StremioManifest>
  changed(): void
} & ({ store: JsonStore<InstalledAddon[] | null> } | {
  filePath: string
  /** When given (and available), manifest URLs (they embed API keys) are encrypted in addons.json. */
  crypto?: SecretCrypto
})

export function supportsResource(addon: InstalledAddon, resource: AddonResource, type?: string, id?: string): boolean {
  return addon.manifest.resources.some((entry) => {
    if (!entry || (typeof entry === 'string' ? entry : entry.name) !== resource) return false
    const types = typeof entry === 'string' ? addon.manifest.types : entry.types ?? addon.manifest.types
    const prefixes = typeof entry === 'string' ? addon.manifest.idPrefixes : entry.idPrefixes
    return (!type || types.includes(type)) && (!id || !prefixes?.length || prefixes.some((prefix) => id.startsWith(prefix)))
  })
}

const ENC = 'enc:'

export function createAddonFileStore(filePath: string, crypto?: SecretCrypto): JsonStore<InstalledAddon[] | null> {
  const protect = crypto?.isAvailable() ? crypto : undefined
  let legacy = false
  // Ciphertext we could not decrypt (crypto unavailable/failed): kept verbatim so a save never destroys it.
  const locked = new Map<string, string>()
  const store = createJsonStore<InstalledAddon[] | null>({
    filePath, defaults: null, schemaVersion: 2,
    // v1 held plaintext URLs: accept them and rewrite encrypted below.
    migrate: (raw) => { legacy = true; return Array.isArray(raw) ? raw as InstalledAddon[] : null },
    encode: (addons) => addons ? addons.map((a) => {
      if (!a.manifestUrl) { const cipher = locked.get(a.id); return cipher ? { ...a, manifestUrl: cipher } : a }
      return protect ? { ...a, manifestUrl: ENC + protect.encrypt(a.manifestUrl) } : a
    }) : addons,
    decode: (raw) => !Array.isArray(raw) ? null : (raw as InstalledAddon[]).map((a) => {
      if (!a.manifestUrl) return a
      if (!a.manifestUrl.startsWith(ENC)) { legacy = true; return a } // plaintext record inside a v2 file: re-encrypt when possible
      try {
        if (!protect) throw new Error('locked')
        return { ...a, manifestUrl: protect.decrypt(a.manifestUrl.slice(ENC.length)) }
      } catch { locked.set(a.id, a.manifestUrl); return { ...a, manifestUrl: '' } }
    })
  })
  if (legacy && protect && store.get() !== null) store.set(store.get())
  return store
}

export function createAddonRegistry(deps: RegistryDeps): AddonRegistryService & {
  toggle(id: string, enabled: boolean): Promise<InstalledAddon>
  reorder(ids: string[]): Promise<InstalledAddon[]>
  flush(): Promise<void>
} {
  const { fetchManifest, changed } = deps
  const store = 'store' in deps ? deps.store : createAddonFileStore(deps.filePath, deps.crypto)
  const ready = store.get() !== null ? Promise.resolve() : Promise.all(seeds.map(async ({ url, fallback }, order): Promise<InstalledAddon> => {
    const manifest = url ? await fetchManifest(url, fallback.name).catch(() => fallback) : fallback
    return { id: manifest.id, manifestUrl: url, manifest, enabled: true, kind: url ? 'stremio' : 'native', order, configurable: Boolean(manifest.behaviorHints?.configurable) }
  })).then(async (addons) => {
    store.set(addons)
    await store.flush()
    changed()
  })
  // Seed hydration runs in the background; callers still observe rejections via `await ready`.
  ready.catch(() => undefined)

  const commit = async (update: (addons: InstalledAddon[]) => InstalledAddon[]): Promise<InstalledAddon[]> => {
    await ready
    const next = store.update((addons) => update(addons ?? []).map((addon, order) => ({ ...addon, order })))!
    await store.flush()
    changed()
    return next
  }
  const list = async (): Promise<InstalledAddon[]> => {
    await ready
    return (store.get() ?? []).sort((a, b) => a.order - b.order)
  }
  return {
    list,
    async listFor(resource, type, id) {
      return (await list()).filter((addon) => addon.enabled && supportsResource(addon, resource, type, id))
    },
    async installFromUrl(input, opts) {
      const url = manifestUrl(input).href
      const manifest = await fetchManifest(url)
      if (seeds.some((seed) => !seed.url && seed.fallback.id === manifest.id)) throw new Error('Identificatore riservato')
      if (manifest.behaviorHints?.configurationRequired) throw new Error(`${manifest.name}: configurazione necessaria`)
      const next = await commit((addons) => {
        const existing = addons.find((a) => a.id === opts?.replaceId && a.kind !== 'native') ?? addons.find((a) => a.id === manifest.id)
        const addon: InstalledAddon = {
          id: manifest.id, manifestUrl: url, manifest, kind: opts?.kind ?? 'stremio',
          enabled: existing?.enabled ?? true, order: existing?.order ?? addons.length,
          configurable: Boolean(manifest.behaviorHints?.configurable)
        }
        return existing ? addons.flatMap((a) => a.id === existing.id ? [addon] : a.id === addon.id ? [] : [a]) : [...addons, addon]
      })
      return next.find((a) => a.id === manifest.id)!
    },
    async remove(id) {
      await commit((addons) => addons.filter((a) => a.id !== id))
    },
    async toggle(id, enabled) {
      const next = await commit((addons) => {
        if (!addons.some((a) => a.id === id)) throw new Error('Componente aggiuntivo non trovato')
        return addons.map((a) => a.id === id ? { ...a, enabled } : a)
      })
      return next.find((a) => a.id === id)!
    },
    reorder: (ids) => commit((addons) => orderByIds(addons, ids)),
    flush: () => store.flush()
  }
}
