import { shade, rng } from './color'

export type Coat = 'naked' | 'semi' | 'smooth' | 'drip'
export type Topping = 'berries' | 'truffles' | 'crumbs' | 'nuts' | 'macarons' | 'chocolate' | 'flowers' | 'cherries'

export interface TierSpec {
  cx: number
  top: number
  h: number
  rx: number
  ry: number
  sponge: string
  cream: string
  filling?: string
  coat: Coat
  coatColor?: string
  glaze?: string
  layers?: number
  base?: string // песочная основа (чизкейк)
}

const band = (cx: number, rx: number, ry: number, y1: number, y2: number) =>
  `M${cx - rx},${y1} A${rx},${ry} 0 0 0 ${cx + rx},${y1} L${cx + rx},${y2} A${rx},${ry} 0 0 1 ${cx - rx},${y2} Z`

function dripPath(t: TierSpec, seed: number): string {
  const r = rng(seed)
  const drips = Array.from({ length: 9 }, (_, i) => ({
    x: t.cx - t.rx + ((i + 0.5) / 9) * 2 * t.rx + (r() - 0.5) * 8,
    amp: t.h * (0.18 + r() * 0.42),
    w: 3.2 + r() * 2,
  }))
  const pts: string[] = []
  const back: string[] = []
  const N = 90
  for (let i = 0; i <= N; i++) {
    const th = Math.PI - (i / N) * Math.PI
    const x = t.cx + t.rx * Math.cos(th)
    const y = t.top + t.ry * Math.sin(th)
    let d = t.h * 0.07
    for (const dr of drips) d += dr.amp * Math.exp(-(((x - dr.x) / dr.w) ** 2))
    // по краям цилиндра подтёки визуально короче
    d *= 0.35 + 0.65 * Math.sin(th)
    pts.push(`${x.toFixed(1)},${(y + d).toFixed(1)}`)
    back.push(`${x.toFixed(1)},${(y - 0.5).toFixed(1)}`)
  }
  return `M${pts.join(' L')} L${back.reverse().join(' L')} Z`
}

export function Tier({ t, id, seed = 1 }: { t: TierSpec; id: string; seed?: number }) {
  const body = `M${t.cx - t.rx},${t.top} L${t.cx - t.rx},${t.top + t.h} A${t.rx},${t.ry} 0 0 0 ${t.cx + t.rx},${t.top + t.h} L${t.cx + t.rx},${t.top} Z`
  const coatColor = t.coatColor ?? t.cream
  const layers = t.layers ?? 3
  const bands: JSX.Element[] = []
  const baseH = t.base ? t.h * 0.2 : 0

  if (t.coat === 'naked' || t.coat === 'semi') {
    const usable = t.h - baseH
    const step = usable / layers
    for (let i = 0; i < layers; i++) {
      const y1 = t.top + i * step + step * 0.16
      const y2 = t.top + (i + 1) * step
      bands.push(
        <path key={`s${i}`} d={band(t.cx, t.rx, t.ry, y1, y2)} fill={t.sponge} opacity={t.coat === 'semi' ? 0.5 : 1} />,
      )
      if (t.filling && t.coat === 'naked' && i < layers - 1) {
        bands.push(<path key={`f${i}`} d={band(t.cx, t.rx, t.ry, y2 - 0.1, y2 + step * 0.16)} fill={t.filling} />)
      }
    }
  }

  const topFill = t.coat === 'drip' && t.glaze ? t.glaze : t.coat === 'naked' ? t.cream : coatColor
  return (
    <g>
      <defs>
        <linearGradient id={`${id}-sh`} x1="0" x2="1">
          <stop offset="0" stopColor="#000" stopOpacity="0.28" />
          <stop offset="0.22" stopColor="#000" stopOpacity="0.04" />
          <stop offset="0.38" stopColor="#fff" stopOpacity="0.16" />
          <stop offset="0.55" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity="0.32" />
        </linearGradient>
        <radialGradient id={`${id}-top`} cx="0.42" cy="0.35" r="0.75">
          <stop offset="0" stopColor={shade(topFill, 0.18)} />
          <stop offset="1" stopColor={shade(topFill, -0.06)} />
        </radialGradient>
      </defs>
      <path d={body} fill={t.coat === 'naked' ? t.cream : coatColor} />
      {bands}
      {t.base && <path d={band(t.cx, t.rx, t.ry, t.top + t.h - baseH, t.top + t.h)} fill={t.base} />}
      {t.coat === 'drip' && t.glaze && <path d={dripPath(t, seed)} fill={t.glaze} />}
      <path d={body} fill={`url(#${id}-sh)`} />
      <ellipse cx={t.cx} cy={t.top} rx={t.rx} ry={t.ry} fill={`url(#${id}-top)`} />
      {t.coat === 'drip' && t.glaze && (
        <ellipse cx={t.cx - t.rx * 0.28} cy={t.top - t.ry * 0.25} rx={t.rx * 0.32} ry={t.ry * 0.22} fill="#fff" opacity="0.18" />
      )}
    </g>
  )
}

/* ---------- Топпинги ---------- */

export function ringPoints(cx: number, cy: number, rx: number, ry: number, n: number, k = 0.72, offset = 0) {
  return Array.from({ length: n }, (_, i) => {
    const a = offset + (i / n) * Math.PI * 2
    return { x: cx + Math.cos(a) * rx * k, y: cy + Math.sin(a) * ry * k, a }
  }).sort((p, q) => p.y - q.y)
}

export function Strawberry({ x, y, s = 1, flip = false }: { x: number; y: number; s?: number; flip?: boolean }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${flip ? -s : s} ${s})`}>
      <path d="M0,-9 C8,-9 10,-3 8,3 C6,8 2,11 0,12 C-2,11 -6,8 -8,3 C-10,-3 -8,-9 0,-9 Z" fill="#C8283A" />
      <path d="M-3,-6 C-1,-8 3,-8 5,-5 C3,-6 -1,-6 -3,-6 Z" fill="#fff" opacity=".35" />
      {[[-4, -2], [0, 0], [4, -2], [-2, 4], [2, 4], [0, 8]].map(([a, b], i) => (
        <ellipse key={i} cx={a} cy={b} rx=".7" ry="1" fill="#F6D27A" />
      ))}
      <path d="M0,-9 L-6,-13 L-2,-10 L0,-15 L2,-10 L6,-13 Z" fill="#3E7B3A" />
    </g>
  )
}

export function Blueberry({ x, y, s = 1 }: { x: number; y: number; s?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <circle r="5" fill="#2E3A63" />
      <circle cx="-1.6" cy="-1.8" r="1.4" fill="#fff" opacity=".35" />
      <path d="M-1.2,-4 L0,-3 L1.2,-4" stroke="#1B2140" strokeWidth=".8" fill="none" />
    </g>
  )
}

export function Truffle({ x, y, s = 1, color = '#3B2418' }: { x: number; y: number; s?: number; color?: string }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <circle r="8" fill={color} />
      <circle cx="-2.6" cy="-3" r="3" fill="#fff" opacity=".14" />
      <circle cx="2" cy="1" r=".8" fill={shade(color, 0.3)} />
      <circle cx="-1" cy="3" r=".7" fill={shade(color, 0.3)} />
      <circle cx="3.5" cy="-2" r=".6" fill={shade(color, 0.3)} />
    </g>
  )
}

export function MiniMacaron({ x, y, s = 1, color }: { x: number; y: number; s?: number; color: string }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s}) rotate(-12)`}>
      <ellipse cy="4" rx="9" ry="4" fill={shade(color, -0.12)} />
      <rect x="-8" y="-1" width="16" height="4" rx="2" fill="#FBF4EA" />
      <ellipse cy="-2" rx="9" ry="4.5" fill={color} />
      <ellipse cx="-3" cy="-3.5" rx="3.5" ry="1.4" fill="#fff" opacity=".3" />
    </g>
  )
}

export function Flower({ x, y, s = 1, color = '#F2B8C6' }: { x: number; y: number; s?: number; color?: string }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s} ${s * 0.75})`}>
      {[0, 72, 144, 216, 288].map((a) => (
        <ellipse key={a} cx="0" cy="-5" rx="3.6" ry="5.4" fill={color} transform={`rotate(${a})`} />
      ))}
      <circle r="2.6" fill="#F3C64E" />
    </g>
  )
}

export function Shard({ x, y, s = 1, color = '#2E1A12' }: { x: number; y: number; s?: number; color?: string }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <path d="M-6,4 L-3,-16 L7,-10 L5,4 Z" fill={color} />
      <path d="M-3,-16 L7,-10 L1,-9 Z" fill="#fff" opacity=".12" />
    </g>
  )
}

export function Walnut({ x, y, s = 1 }: { x: number; y: number; s?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <path d="M-6,0 C-7,-5 -2,-7 0,-5 C2,-7 7,-5 6,0 C6,5 2,6 0,4 C-2,6 -6,5 -6,0 Z" fill="#A86E3C" />
      <path d="M0,-5 L0,4 M-3,-2 C-2,0 -3,2 -4,3 M3,-2 C2,0 3,2 4,3" stroke="#7A4A22" strokeWidth=".9" fill="none" />
    </g>
  )
}

export function Cherry({ x, y, s = 1 }: { x: number; y: number; s?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <path d="M0,-6 C1,-12 4,-16 8,-18" stroke="#5B3A1F" strokeWidth="1.3" fill="none" strokeLinecap="round" />
      <circle r="6.5" fill="#8E1F2F" />
      <circle cx="-2" cy="-2.2" r="2" fill="#fff" opacity=".35" />
    </g>
  )
}

export function Toppings({ kind, cx, cy, rx, ry, seed = 3, color }: { kind: Topping; cx: number; cy: number; rx: number; ry: number; seed?: number; color?: string }) {
  const r = rng(seed)
  const s = rx / 60
  switch (kind) {
    case 'berries': {
      const pts = ringPoints(cx, cy, rx, ry, 7, 0.68, 0.3)
      return (
        <g>
          {pts.map((p, i) =>
            i % 3 === 1 ? <Blueberry key={i} x={p.x} y={p.y - 2} s={s} /> : <Strawberry key={i} x={p.x} y={p.y - 6 * s} s={s * 0.95} flip={i % 2 === 0} />,
          )}
          <Strawberry x={cx} y={cy - 7 * s} s={s * 1.1} />
        </g>
      )
    }
    case 'cherries':
      return (
        <g>
          {ringPoints(cx, cy, rx, ry, 6, 0.66, 0.5).map((p, i) => (
            <Cherry key={i} x={p.x} y={p.y - 4} s={s * 0.9} />
          ))}
        </g>
      )
    case 'truffles':
      return (
        <g>
          {ringPoints(cx, cy, rx, ry, 8, 0.74, 0.2).map((p, i) => (
            <Truffle key={i} x={p.x} y={p.y - 5 * s} s={s * 0.9} color={i % 2 ? '#3B2418' : '#5B3A29'} />
          ))}
          <Shard x={cx - 4} y={cy - 2} s={s} />
          <Shard x={cx + 6} y={cy} s={s * 0.8} color="#4A2C1F" />
        </g>
      )
    case 'crumbs':
      return (
        <g>
          {Array.from({ length: 70 }, (_, i) => {
            const a = r() * Math.PI * 2
            const d = Math.sqrt(r()) * 0.94
            return (
              <circle key={i} cx={cx + Math.cos(a) * rx * d} cy={cy + Math.sin(a) * ry * d} r={(0.8 + r() * 1.6) * s} fill={shade(color ?? '#C98A4B', (r() - 0.5) * 0.3)} />
            )
          })}
        </g>
      )
    case 'nuts':
      return (
        <g>
          {ringPoints(cx, cy, rx, ry, 7, 0.7, 0.1).map((p, i) => (
            <Walnut key={i} x={p.x} y={p.y - 2} s={s * 1.05} />
          ))}
          <Walnut x={cx} y={cy - 2} s={s * 1.2} />
        </g>
      )
    case 'macarons': {
      const cols = ['#E9A1B3', '#B9D69B', '#F3D9A4', '#C7A2D6']
      return (
        <g>
          {ringPoints(cx, cy, rx, ry, 5, 0.62, 0.9).map((p, i) => (
            <MiniMacaron key={i} x={p.x} y={p.y - 5 * s} s={s} color={cols[i % cols.length]} />
          ))}
        </g>
      )
    }
    case 'chocolate':
      return (
        <g>
          {ringPoints(cx, cy, rx, ry, 6, 0.55, 0.4).map((p, i) => (
            <Shard key={i} x={p.x} y={p.y} s={s * (0.8 + (i % 3) * 0.15)} color={i % 2 ? '#2E1A12' : '#5B3A29'} />
          ))}
          <Truffle x={cx} y={cy - 4} s={s * 0.8} />
        </g>
      )
    case 'flowers':
      return (
        <g>
          {ringPoints(cx, cy, rx, ry, 6, 0.7, 0.7).map((p, i) => (
            <Flower key={i} x={p.x} y={p.y - 3} s={s} color={['#F2B8C6', '#F7E2A6', '#D9C2E8'][i % 3]} />
          ))}
        </g>
      )
  }
}

export function Topper({ cx, top, s = 1, text }: { cx: number; top: number; s?: number; text?: string }) {
  return (
    <g transform={`translate(${cx} ${top}) scale(${s})`}>
      <path d="M-14,-4 L-14,-34 M14,-4 L14,-34" stroke="#B88A3E" strokeWidth="1.6" />
      <path d="M-22,-46 Q0,-54 22,-46 L22,-32 Q0,-40 -22,-32 Z" fill="#C9A25E" />
      <path d="M-22,-46 Q0,-54 22,-46" stroke="#E8CB8E" strokeWidth="1" fill="none" />
      <text x="0" y="-38" textAnchor="middle" {...((text?.length ?? 9) > 8 ? { textLength: 38, lengthAdjust: 'spacingAndGlyphs' as const } : {})} fontFamily="'Cormorant Garamond', Georgia, serif" fontStyle="italic" fontWeight="700" fontSize="10" fill="#FFF8EA">
        {text || 'Happy day'}
      </text>
    </g>
  )
}

export function Plate({ cx, cy, rx, ry, id }: { cx: number; cy: number; rx: number; ry: number; id: string }) {
  return (
    <g>
      <defs>
        <radialGradient id={`${id}-shadow`}>
          <stop offset="0.55" stopColor="#3A2214" stopOpacity="0.28" />
          <stop offset="1" stopColor="#3A2214" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx={cx} cy={cy + ry * 0.9} rx={rx * 1.12} ry={ry * 1.25} fill={`url(#${id}-shadow)`} />
      <ellipse cx={cx} cy={cy + 3} rx={rx} ry={ry} fill="#E7DCCD" />
      <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill="#FFFDF8" />
      <ellipse cx={cx} cy={cy} rx={rx * 0.82} ry={ry * 0.72} fill="none" stroke="#EFE6D8" strokeWidth="1.2" />
    </g>
  )
}
