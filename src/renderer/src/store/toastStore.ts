import { create } from 'zustand'

export type ToastKind = 'success' | 'error' | 'info'
export interface ToastItem {
  id: number
  kind: ToastKind
  message: string
}

interface ToastStore {
  toasts: ToastItem[]
  show: (message: string, kind?: ToastKind) => void
  dismiss: (id: number) => void
}

let nextId = 1

export const useToasts = create<ToastStore>((set, get) => ({
  toasts: [],
  show: (message, kind = 'info') => {
    const id = nextId++
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, kind, message }] }))
    setTimeout(() => get().dismiss(id), kind === 'error' ? 7000 : 4000)
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }))
}))

export const toast = {
  success: (m: string): void => useToasts.getState().show(m, 'success'),
  error: (m: string): void => useToasts.getState().show(m, 'error'),
  info: (m: string): void => useToasts.getState().show(m, 'info')
}
