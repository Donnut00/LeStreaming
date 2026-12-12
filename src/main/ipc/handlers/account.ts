import type { PartialLeApiHandlers } from '../registry'
import type { SyncEngine } from '../../sync/engine'

export function createAccountHandlers(engine: SyncEngine): PartialLeApiHandlers {
  return {
    authGetState: () => engine.authGetState(),
    authLogin: (input) => engine.authLogin(input),
    authFirstLoginChoice: (choice) => engine.authFirstLoginChoice(choice),
    authLogout: (force) => engine.authLogout(force),
    accountSetAvatar: (bytes, mime) => engine.accountSetAvatar(bytes, mime),
    accountRemoveAvatar: () => engine.accountRemoveAvatar(),
    accountChangePassword: (c, n, f) => engine.accountChangePassword(c, n, f),
    syncGetStatus: async () => engine.syncGetStatus(),
    syncNow: () => engine.syncNow(),
    secretsListMasked: () => engine.secretsListMasked()
  }
}
