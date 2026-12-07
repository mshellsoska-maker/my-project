import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { Art, CustomCake, Product } from '@/api/types'

export type CartItem =
  | {
      key: string
      type: 'product'
      productId: number
      title: string
      art: Art
      imageUrl: string | null
      unit: 'pcs' | 'kg'
      price: number // за штуку или за 1 кг (снимок; актуальная цена подтягивается из каталога)
      weightKg: number | null
      leadDays: number
      qty: number
    }
  | {
      key: string
      type: 'custom'
      title: string
      config: CustomCake
      price: number
      details: string
      qty: number
    }

interface CartState {
  items: CartItem[]
  addProduct(p: Product, qty: number, weightKg: number | null): void
  addCustom(config: CustomCake, price: number, details: string): void
  setQty(key: string, qty: number): void
  remove(key: string): void
  clear(): void
}

export const MAX_QTY = 20

export const useCart = create<CartState>()(
  persist(
    (set) => ({
      items: [],
      addProduct: (p, qty, weightKg) =>
        set((s) => {
          const key = `p${p.id}${weightKg ? `@${weightKg}` : ''}`
          const existing = s.items.find((i) => i.key === key)
          if (existing)
            return { items: s.items.map((i) => (i.key === key ? { ...i, qty: Math.min(MAX_QTY, i.qty + qty) } : i)) }
          const item: CartItem = {
            key,
            type: 'product',
            productId: p.id,
            title: p.name,
            art: p.art,
            imageUrl: p.image_url,
            unit: p.unit,
            price: p.price,
            weightKg,
            leadDays: p.lead_days,
            qty: Math.min(MAX_QTY, qty),
          }
          return { items: [...s.items, item] }
        }),
      addCustom: (config, price, details) =>
        set((s) => ({
          items: [
            ...s.items,
            { key: `c${Date.now().toString(36)}`, type: 'custom', title: 'Торт по вашему дизайну', config, price, details, qty: 1 },
          ],
        })),
      setQty: (key, qty) =>
        set((s) => ({
          items: qty <= 0 ? s.items.filter((i) => i.key !== key) : s.items.map((i) => (i.key === key ? { ...i, qty: Math.min(MAX_QTY, qty) } : i)),
        })),
      remove: (key) => set((s) => ({ items: s.items.filter((i) => i.key !== key) })),
      clear: () => set({ items: [] }),
    }),
    { name: 'ladushkoff-cart', version: 1 },
  ),
)

export const cartCount = (items: CartItem[]) => items.reduce((s, i) => s + i.qty, 0)
