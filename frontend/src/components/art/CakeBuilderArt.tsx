import { useId } from 'react'
import type { ConstructorConfig, CustomCake } from '@/api/types'
import { Plate, Tier, Toppings, Topper, type Coat } from './Cake'

/** Живой предпросмотр торта из конструктора. */
export function CakeBuilderArt({ cfg, value }: { cfg: ConstructorConfig; value: CustomCake }) {
  const id = useId().replace(/:/g, '')
  const size = cfg.sizes.find((s) => s.id === value.size) ?? cfg.sizes[0]
  const sponge = cfg.sponges.find((s) => s.id === value.sponge) ?? cfg.sponges[0]
  const filling = cfg.fillings.find((s) => s.id === value.filling) ?? cfg.fillings[0]
  const coating = cfg.coatings.find((s) => s.id === value.coating) ?? cfg.coatings[0]
  const style = (coating.style ?? 'smooth') as Coat
  const scale = 0.82 + Math.min(size.weight, 2) * 0.09
  const two = size.tiers > 1
  const base = {
    sponge: sponge.color ?? '#F0D29A',
    cream: '#FBF4EA',
    filling: filling.color,
    coat: style,
    coatColor: coating.color,
    glaze: coating.glaze,
    layers: 3,
  }
  const lower = two
    ? { ...base, cx: 100, top: 112, h: 44, rx: 66, ry: 17 }
    : { ...base, cx: 100, top: 96 - scale * 10, h: 50 + scale * 10, rx: 52 + scale * 12, ry: 15 + scale * 2 }
  const upper = two ? { ...base, cx: 100, top: 74, h: 38, rx: 44, ry: 12 } : null
  const topT = upper ?? lower
  const decor = value.decor
  const decorOrder: ('berries' | 'macarons' | 'chocolate' | 'flowers')[] = ['berries', 'macarons', 'chocolate', 'flowers']
  const active = decorOrder.filter((d) => decor.includes(d))
  const inscription = value.inscription.trim()

  return (
    <svg viewBox="0 0 200 200" className="h-full w-full" aria-label="Предпросмотр торта">
      <Plate cx={100} cy={lower.top + lower.h + 2} rx={lower.rx + 20} ry={lower.ry + 5} id={id} />
      <Tier t={lower} id={`${id}l`} seed={3} />
      {upper && <Tier t={upper} id={`${id}u`} seed={5} />}
      {inscription && !decor.includes('topper') && (
        <text
          x={topT.cx}
          y={topT.top + 2}
          textAnchor="middle"
          transform={`translate(0 ${topT.top + 2}) scale(1 0.42) translate(0 ${-(topT.top + 2)})`}
          fontFamily="'Cormorant Garamond', Georgia, serif"
          fontStyle="italic"
          fontWeight="700"
          fontSize={upper ? 14 : 17}
          fill={style === 'drip' ? '#FBF4EA' : '#5B3A29'}
        >
          {inscription.length > 18 ? inscription.slice(0, 17) + '…' : inscription}
        </text>
      )}
      {active.map((d, i) => (
        <Toppings key={d} kind={d} cx={topT.cx} cy={topT.top} rx={topT.rx * (active.length > 1 && i > 0 ? 0.9 : 1)} ry={topT.ry} seed={i + 2} />
      ))}
      {decor.includes('topper') && <Topper cx={topT.cx} top={topT.top + 2} s={upper ? 0.9 : 1} text={inscription ? inscription.slice(0, 14) : undefined} />}
    </svg>
  )
}

/** Срез торта: бисквит и начинка. */
export function CakeSlice({ sponge, filling, cream }: { sponge: string; filling: string; cream: string }) {
  return (
    <svg viewBox="0 0 60 44" className="h-full w-full">
      <path d="M4,10 L56,4 L56,40 L4,40 Z" fill={cream} />
      {[0, 1, 2].map((i) => (
        <g key={i}>
          <rect x="4" y={12 + i * 9.5} width="52" height="6.5" fill={sponge} />
          {i < 2 && <rect x="4" y={18.5 + i * 9.5} width="52" height="3" fill={filling} />}
        </g>
      ))}
      <path d="M4,10 L56,4 L56,8 L4,13 Z" fill={cream} />
    </svg>
  )
}
