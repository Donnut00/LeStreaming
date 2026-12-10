import { create } from 'zustand'

interface TourStore {
  tourId: string | null
  index: number
  start: (id: string) => void
  next: () => void
  stop: () => void
}

export const useTour = create<TourStore>((set) => ({
  tourId: null,
  index: 0,
  start: (id) => set({ tourId: id, index: 0 }),
  next: () => set((s) => ({ index: s.index + 1 })),
  stop: () => set({ tourId: null, index: 0 })
}))
