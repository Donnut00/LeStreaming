import type { BrowserWindow } from 'electron'
import type { LeEventName, LeEvents } from '@shared/ipc'
import { createPlayerSessionManager, type PlayerSessionManager } from '../../player/session'
import type { LibraryService, TraktScrobbleService } from '@core/services'
import type { SettingsStore } from '@core/store/settings'
import type { PartialLeApiHandlers } from '../registry'

export interface Wp3Deps {
  settingsStore: SettingsStore
  library: LibraryService
  trakt: TraktScrobbleService
  getMainWindow: () => BrowserWindow | null
  emit: <E extends LeEventName>(event: E, payload: LeEvents[E]) => void
}

export interface Wp3Module {
  handlers: PartialLeApiHandlers
  session: PlayerSessionManager
}

export function createWp3Module(deps: Wp3Deps): Wp3Module {
  const session = createPlayerSessionManager(deps)

  const handlers: PartialLeApiHandlers = {
    playerOpen: (request) => session.open({ ...request, localFile: false }),
    playerCommand: (command) => session.command(command),
    playerClose: () => session.close(),
    playerGetSession: async () => session.getSession()
  }

  return { handlers, session }
}
