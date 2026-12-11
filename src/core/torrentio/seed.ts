import { TORRENTIO_ID } from './config'

interface SeedDeps {
  settings: { get(): { torrentioSeeded: boolean }; update(patch: { torrentioSeeded: boolean }): unknown; flush(): Promise<void> }
  registry: { list(): Promise<Array<{ id: string }>> }
  install(): Promise<unknown>
}

/** Installs Torrentio on the very first run only, so a manual uninstall is respected afterwards. */
export async function seedTorrentioOnce({ settings, registry, install }: SeedDeps): Promise<void> {
  if (settings.get().torrentioSeeded) return
  if (!(await registry.list()).some((addon) => addon.id === TORRENTIO_ID)) await install()
  settings.update({ torrentioSeeded: true })
  await settings.flush()
}

/** Rewrites Torrentio (e.g. after a debrid key change) only if the user still has it installed. */
export async function refreshTorrentioIfInstalled({ registry, install }: Pick<SeedDeps, 'registry' | 'install'>): Promise<void> {
  if ((await registry.list()).some((addon) => addon.id === TORRENTIO_ID)) await install()
}
