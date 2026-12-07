import type { AppConfig, Product } from '@/api/types'
import type { CartItem } from '@/store/cart'
import { kgPrice } from './pricing'

export interface CartLine {
  item: CartItem
  unitPrice: number
  total: number
  available: boolean
  leadDays: number
}

/** Строки корзины с актуальными ценами и наличием из каталога. */
export function cartLines(items: CartItem[], products: Product[] | undefined, cfg: AppConfig | undefined): CartLine[] {
  return items.map((item) => {
    if (item.type === 'custom') {
      return { item, unitPrice: item.price, total: item.price * item.qty, available: true, leadDays: cfg?.constructor.lead_days ?? 3 }
    }
    const fresh = products?.find((p) => p.id === item.productId)
    const price = fresh?.price ?? item.price
    const unitPrice = item.unit === 'kg' && item.weightKg ? kgPrice(price, item.weightKg) : price
    const available = products ? Boolean(fresh?.is_available) : true
    return { item, unitPrice, total: unitPrice * item.qty, available, leadDays: fresh?.lead_days ?? item.leadDays }
  })
}

export const linesTotal = (lines: CartLine[]) => lines.reduce((s, l) => s + (l.available ? l.total : 0), 0)
export const maxLead = (lines: CartLine[]) => lines.reduce((m, l) => (l.available ? Math.max(m, l.leadDays) : m), 0)
