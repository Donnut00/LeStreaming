import { dialog } from 'electron'
import { createSettingsSecretHandlers } from '@core/compose'
import type { SecretStore } from '@core/store/secrets'
import type { SettingsStore } from '@core/store/settings'
import type { PartialLeApiHandlers } from '../registry'

export interface CoreHandlerDeps {
  settings: SettingsStore
  secrets: SecretStore
}

export function createCoreHandlers(deps: CoreHandlerDeps): PartialLeApiHandlers {
  return {
    ...createSettingsSecretHandlers(deps),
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
