import { dialog } from 'electron'
import type { SecretStore } from '@core/store/secrets'
import type { SettingsStore } from '@core/store/settings'
import type { PartialLeApiHandlers } from '../registry'

export interface CoreHandlerDeps {
  settings: SettingsStore
  secrets: SecretStore
}

export function createCoreHandlers(deps: CoreHandlerDeps): PartialLeApiHandlers {
  return {
    settingsGet: async () => deps.settings.get(),
    settingsUpdate: async (patch) => deps.settings.update(patch),
    secretsSet: async (key, value) => deps.secrets.set(key, value),
    secretsHas: async (key) => deps.secrets.has(key),
    secretsClear: async (key) => deps.secrets.clear(key),
    dialogsOpenFile: async (options) => {
      const result = await dialog.showOpenDialog({
        title: options?.title,
        defaultPath: options?.defaultPath,
        filters: options?.filters,
        properties: ['openFile']
      })
      if (result.canceled || result.filePaths.length === 0) return null
      return result.filePaths[0]
    }
  }
}
