/* Предпросмотр цены на клиенте. Источник истины — сервер (backend/app/pricing.py);
   совпадение формул проверяется общими кейсами shared/pricing_cases.json. */
import type { ConstructorConfig, CustomCake, Option } from '@/api/types'

export const round10 = (v: number) => Math.floor(v / 10 + 0.5) * 10

function pick<T extends { id: string }>(list: T[], id: string, what: string): T {
  const o = list.find((x) => x.id === id)
  if (!o) throw new Error(`Неизвестный вариант: ${what}`)
  return o
}

export interface CakeQuote {
  price: number
  weight: number
  details: string
}

export function quoteCustomCake(cfg: ConstructorConfig, c: CustomCake): CakeQuote {
  const size = pick(cfg.sizes, c.size, 'размер')
  const sponge = pick(cfg.sponges, c.sponge, 'бисквит')
  const filling = pick(cfg.fillings, c.filling, 'начинка')
  const coating = pick(cfg.coatings, c.coating, 'покрытие')
  const decor: Option[] = [...new Set(c.decor)].map((d) => pick(cfg.decor, d, 'декор'))
  const inscription = c.inscription.trim()
  if (inscription.length > cfg.inscription_max) throw new Error('Слишком длинная надпись')

  const perKg = cfg.base_per_kg + (sponge.extra_per_kg ?? 0) + (filling.extra_per_kg ?? 0) + (coating.extra_per_kg ?? 0)
  let total = perKg * size.weight + decor.reduce((s, d) => s + (d.price ?? 0), 0)
  if (inscription) total += cfg.inscription_price

  const parts = [
    size.label,
    `бисквит: ${sponge.label.toLowerCase()}`,
    `начинка: ${filling.label.toLowerCase()}`,
    `покрытие: ${coating.label.toLowerCase()}`,
  ]
  if (decor.length) parts.push('декор: ' + decor.map((d) => d.label.toLowerCase()).join(', '))
  if (inscription) parts.push(`надпись: «${inscription}»`)
  return { price: round10(total), weight: size.weight, details: parts.join('; ') }
}

export function kgPrice(pricePerKg: number, weight: number): number {
  return round10(pricePerKg * weight)
}
