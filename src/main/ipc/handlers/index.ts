import { mergeHandlers, type LeApiHandlers, type PartialLeApiHandlers } from '../registry'
import { createCoreHandlers, type CoreHandlerDeps } from './core'

/**
 * Compose all IPC handler modules.
 * Work packages add their own handler file in src/main/ipc/handlers/
 * and pass its PartialLeApiHandlers into extraModules (or append here).
 */
export function buildAppHandlers(
  coreDeps: CoreHandlerDeps,
  ...extraModules: PartialLeApiHandlers[]
): LeApiHandlers {
  return mergeHandlers(createCoreHandlers(coreDeps), ...extraModules)
}
