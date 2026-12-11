import { useCallback } from 'react'
import type { DeepPartial, Settings } from '@shared/types'
import { it } from '@shared/i18n/it'
import { errorMessage } from '../lib/api'
import { useSettings } from '../store/settingsStore'
import { toast } from '../store/toastStore'

/** Returns a saver that updates settings and shows a "salvato" / error toast. */
export function useSettingSaver(): (patch: DeepPartial<Settings>, silent?: boolean) => Promise<boolean> {
  const update = useSettings((s) => s.update)
  return useCallback(
    async (patch, silent) => {
      try {
        await update(patch)
        if (!silent) toast.success(it.settings.saved)
        return true
      } catch (e) {
        toast.error(`${it.settings.saveError} ${errorMessage(e, '')}`.trim())
        return false
      }
    },
    [update]
  )
}
