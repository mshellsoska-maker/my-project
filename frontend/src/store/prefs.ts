import { create } from 'zustand'
import { persist } from 'zustand/middleware'

type ThemePref = 'auto' | 'light' | 'dark'

interface Prefs {
  theme: ThemePref
  favorites: number[]
  name: string
  phone: string
  setTheme(t: ThemePref): void
  toggleFavorite(id: number): void
  setContact(name: string, phone: string): void
}

/** Локальные настройки устройства. Имя и телефон хранятся только на устройстве для автозаполнения. */
export const usePrefs = create<Prefs>()(
  persist(
    (set) => ({
      theme: 'auto',
      favorites: [],
      name: '',
      phone: '',
      setTheme: (theme) => set({ theme }),
      toggleFavorite: (id) =>
        set((s) => ({ favorites: s.favorites.includes(id) ? s.favorites.filter((x) => x !== id) : [...s.favorites, id] })),
      setContact: (name, phone) => set({ name, phone }),
    }),
    { name: 'ladushkoff-prefs', version: 1 },
  ),
)
