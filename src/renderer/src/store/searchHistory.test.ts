import { describe, expect, it, vi } from 'vitest'
import { migrateSearchHistory } from './settingsStore'
import { SEARCH_HISTORY_STORAGE_KEY } from '../lib/searchHistory'

describe('search history migration', () => {
  it('only removes local data after a successful settings update', async () => {
    const storage = { getItem: () => '["dune"]', removeItem: vi.fn() }
    const update = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(undefined)
    await expect(migrateSearchHistory([], storage, update)).rejects.toThrow()
    expect(storage.removeItem).not.toHaveBeenCalled()
    await migrateSearchHistory([], storage, update)
    expect(update).toHaveBeenLastCalledWith({ searchHistory: ['dune'] })
    expect(storage.removeItem).toHaveBeenCalledWith(SEARCH_HISTORY_STORAGE_KEY)
  })
  it('does not overwrite account history', async () => {
    const storage = { getItem: () => '["dune"]', removeItem: vi.fn() }
    const update = vi.fn()
    await migrateSearchHistory(['other'], storage, update)
    expect(update).not.toHaveBeenCalled()
    expect(storage.removeItem).not.toHaveBeenCalled()
  })
})
