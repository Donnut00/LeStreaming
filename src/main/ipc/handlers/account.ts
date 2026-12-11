import type { PartialLeApiHandlers } from '../registry'
import type { SyncEngine } from '../../sync/engine'

export function createAccountHandlers(engine: SyncEngine): PartialLeApiHandlers {
  return {
    authGetState: () => engine.authGetState(),
    authLogin: (input) => engine.authLogin(input),
    authFirstLoginChoice: (choice) => engine.authFirstLoginChoice(choice),
    authLogout: (force) => engine.authLogout(force),
    syncGetStatus: async () => engine.syncGetStatus(),
    syncNow: () => engine.syncNow(),
    secretsListMasked: () => engine.secretsListMasked()
  }
}
