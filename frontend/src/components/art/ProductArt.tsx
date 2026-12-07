import { useId } from 'react'
import type { Art } from '@/api/types'
import { rng, shade } from './color'
import { Blueberry, Cherry, Plate, Strawberry, Tier, Toppings, type Coat, type Topping } from './Cake'

const str = (v: unknown, d: string) => (typeof v === 'string' ? v : d)

function CakeArt({ art, id }: { art: Art; id: string }) {
  const sponge = str(art.sponge, '#D9A35B')
  const cream = str(art.cream, '#FBF4EA')
  const coat = str(art.coat, 'smooth') as Coat
  const t = { cx: 100, top: 82, h: 62, rx: 64, ry: 17, sponge, cream, coat, glaze: str(art.glaze, '#2E1A12'), layers: Number(art.layers ?? 3) }
  return (
    <>
      <Plate cx={100} cy={146} rx={86} ry={22} id={id} />
      <Tier t={t} id={id} seed={7} />
      {typeof art.top === 'string' && <Toppings kind={art.top as Topping} cx={100} cy={82} rx={64} ry={17} color={sponge} />}
    </>
  )
}

function CheesecakeArt({ art, id }: { art: Art; id: string }) {
  const t = { cx: 100, top: 92, h: 46, rx: 66, ry: 18, sponge: '#000', cream: str(art.body, '#F6E3B8'), coat: 'drip' as Coat, glaze: str(art.sauce, '#B4233A'), base: str(art.base, '#B9844E') }
  return (
    <>
      <Plate cx={100} cy={140} rx={88} ry={22} id={id} />
      <Tier t={t} id={id} seed={11} />
      <Strawberry x={92} y={86} s={1.1} />
      <Blueberry x={110} y={92} />
      <Blueberry x={79} y={95} s={0.9} />
      <path d="M112,84 q4,-8 10,-6 q-2,6 -10,6 z" fill="#4E8A43" />
    </>
  )
}

function EclairArt({ art, id }: { art: Art; id: string }) {
  const glaze = str(art.glaze, '#3B2418')
  const decor = str(art.decor, '#E8C9A0')
  return (
    <>
      <Plate cx={100} cy={138} rx={84} ry={22} id={id} />
      <g transform="rotate(-14 100 112)">
        <defs>
          <linearGradient id={`${id}-dough`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#E3A75C" />
            <stop offset="1" stopColor="#A9652B" />
          </linearGradient>
        </defs>
        <rect x="28" y="96" width="144" height="38" rx="19" fill={`url(#${id}-dough)`} />
        {[52, 74, 96, 118, 140].map((x) => (
          <path key={x} d={`M${x},128 q4,-6 8,0`} stroke="#8E5223" strokeWidth="1.2" fill="none" opacity=".5" />
        ))}
        <path d="M30,112 C30,96 40,90 52,90 L148,90 C160,90 170,96 170,112 C160,116 150,114 140,117 C128,120 118,115 106,118 C94,121 82,116 70,119 C58,122 44,116 30,112 Z" fill={glaze} />
        <path d="M46,96 L150,96" stroke="#fff" strokeOpacity=".28" strokeWidth="3" strokeLinecap="round" />
        <path d="M50,104 l8,-8 l8,8 l8,-8 l8,8 l8,-8 l8,8 l8,-8 l8,8 l8,-8 l8,8 l8,-8 l8,8" stroke={decor} strokeWidth="2.2" fill="none" strokeLinejoin="round" strokeLinecap="round" />
      </g>
    </>
  )
}

function PotatoArt({ id }: { id: string }) {
  const r = rng(5)
  const blob = (x: number, y: number, s: number, rot: number, k: number) => (
    <g key={k} transform={`translate(${x} ${y}) rotate(${rot}) scale(${s})`}>
      <path d="M-34,6 C-38,-12 -22,-24 -2,-22 C20,-26 38,-14 36,4 C38,22 18,30 0,27 C-20,30 -32,22 -34,6 Z" fill={`url(#${id}-choc)`} />
      {Array.from({ length: 40 }, (_, i) => (
        <circle key={i} cx={(r() - 0.5) * 62} cy={(r() - 0.5) * 42} r={0.6 + r() * 0.9} fill="#3A2216" opacity=".55" />
      ))}
      <path d="M-14,-20 c-3,-6 3,-10 6,-6 c3,-5 9,-1 6,4 z" fill="#FBF1E1" />
      <path d="M8,-21 c-3,-6 3,-10 6,-6 c3,-5 9,-1 6,4 z" fill="#FBF1E1" />
    </g>
  )
  return (
    <>
      <defs>
        <radialGradient id={`${id}-choc`} cx="0.4" cy="0.35" r="0.8">
          <stop offset="0" stopColor="#8A5A3E" />
          <stop offset="1" stopColor="#4E2F20" />
        </radialGradient>
      </defs>
      <Plate cx={100} cy={140} rx={84} ry={22} id={id} />
      {blob(72, 118, 0.95, -10, 1)}
      {blob(128, 112, 1.05, 12, 2)}
    </>
  )
}

function MacaronsArt({ id }: { id: string }) {
  const m = (x: number, y: number, c: string, f: string, k: number, s = 1) => (
    <g key={k} transform={`translate(${x} ${y}) scale(${s})`}>
      <ellipse cy="12" rx="25" ry="9" fill={shade(c, -0.14)} />
      <path d="M-24,9 q2,4 4,0 q2,4 4,0 q2,4 4,0 q2,4 4,0 q2,4 4,0 q2,4 4,0 q2,4 4,0 q2,4 4,0 q2,4 4,0 q2,4 4,0 q2,4 4,0 q2,4 4,0" stroke={shade(c, 0.25)} strokeWidth="2" fill="none" />
      <rect x="-22" y="0" width="44" height="8" rx="4" fill={f} />
      <path d="M-24,-1 q2,4 4,0 q2,4 4,0 q2,4 4,0 q2,4 4,0 q2,4 4,0 q2,4 4,0 q2,4 4,0 q2,4 4,0 q2,4 4,0 q2,4 4,0 q2,4 4,0 q2,4 4,0" stroke={shade(c, 0.2)} strokeWidth="2.4" fill="none" />
      <ellipse cy="-6" rx="25" ry="11" fill={c} />
      <ellipse cx="-7" cy="-10" rx="10" ry="3.4" fill="#fff" opacity=".28" />
    </g>
  )
  return (
    <>
      <Plate cx={100} cy={142} rx={88} ry={22} id={id} />
      {m(74, 92, '#C7A2D6', '#F5E9F8', 1, 0.9)}
      {m(126, 92, '#B9D69B', '#F3F7E8', 2, 0.9)}
      {m(52, 122, '#E9A1B3', '#FBEFF2', 3)}
      {m(100, 126, '#C98A4B', '#F4DDBF', 4)}
      {m(148, 122, '#F3D9A4', '#FFF6E5', 5)}
    </>
  )
}

function TartArt({ id }: { id: string }) {
  return (
    <>
      <Plate cx={100} cy={146} rx={86} ry={22} id={id} />
      <defs>
        <pattern id={`${id}-flute`} width="9" height="40" patternUnits="userSpaceOnUse">
          <rect width="9" height="40" fill="#C98A4B" />
          <rect width="4" height="40" fill="#DDA466" />
        </pattern>
      </defs>
      <path d="M38,104 L50,140 A50,13 0 0 0 150,140 L162,104 Z" fill={`url(#${id}-flute)`} />
      <path d="M38,104 L50,140 A50,13 0 0 0 150,140 L162,104 Z" fill="url(#none)" stroke="#A86E3C" strokeWidth=".6" opacity=".4" />
      <ellipse cx="100" cy="104" rx="62" ry="16" fill="#D99A55" />
      <ellipse cx="100" cy="103" rx="55" ry="13" fill="#F6DFA0" />
      <Strawberry x={78} y={98} s={1.05} flip />
      <Strawberry x={118} y={96} s={1.1} />
      <Strawberry x={100} y={106} s={1.15} />
      <Blueberry x={92} y={92} s={0.9} />
      <Blueberry x={136} y={104} s={0.9} />
      <Blueberry x={64} y={106} s={0.85} />
      <path d="M104,88 q6,-10 14,-7 q-3,8 -14,7 z" fill="#4E8A43" />
    </>
  )
}

function JarArt({ art, id }: { art: Art; id: string }) {
  const layers = (Array.isArray(art.layers) ? art.layers : ['#6B4632', '#F5EBDD']) as string[]
  const top = str(art.top, 'cocoa')
  const yTop = 62
  const yBot = 162
  const h = (yBot - yTop - 8) / layers.length
  return (
    <>
      <defs>
        <clipPath id={`${id}-glass`}>
          <path d={`M62,${yTop} L68,${yBot - 10} Q70,${yBot} 80,${yBot} L120,${yBot} Q130,${yBot} 132,${yBot - 10} L138,${yTop} Z`} />
        </clipPath>
        <radialGradient id={`${id}-sh`}>
          <stop offset="0.5" stopColor="#3A2214" stopOpacity="0.25" />
          <stop offset="1" stopColor="#3A2214" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="100" cy={yBot + 4} rx="60" ry="12" fill={`url(#${id}-sh)`} />
      <g clipPath={`url(#${id}-glass)`}>
        <rect x="50" y={yTop} width="100" height="110" fill="#FBF4EA" />
        {/* слои снизу вверх: рисуем от верхнего к нижнему, чтобы нижние не перекрывались */}
        {layers
          .map((c, i) => ({ c, i }))
          .reverse()
          .map(({ c, i }) => {
            const y = yBot - (i + 1) * h
            return <path key={i} d={`M50,${y + 3} Q75,${y - 3} 100,${y + 2} T150,${y} L150,${yBot} L50,${yBot} Z`} fill={c} />
          })}
        <path d={`M50,${yTop + 6} Q75,${yTop + 2} 100,${yTop + 7} T150,${yTop + 5} L150,${yTop} L50,${yTop} Z`} fill="#fff" opacity=".0" />
      </g>
      <path d={`M62,${yTop} L68,${yBot - 10} Q70,${yBot} 80,${yBot} L120,${yBot} Q130,${yBot} 132,${yBot - 10} L138,${yTop}`} fill="#fff" fillOpacity=".08" stroke="#fff" strokeOpacity=".75" strokeWidth="2" />
      <path d={`M72,${yTop + 10} L76,${yBot - 14}`} stroke="#fff" strokeOpacity=".55" strokeWidth="4" strokeLinecap="round" />
      <path d={`M84,${yTop + 10} L86,${yTop + 40}`} stroke="#fff" strokeOpacity=".3" strokeWidth="2" strokeLinecap="round" />
      <ellipse cx="100" cy={yTop} rx="38" ry="7" fill="none" stroke="#fff" strokeOpacity=".85" strokeWidth="2" />
      {top === 'cocoa' && (
        <g>
          <ellipse cx="100" cy={yTop + 4} rx="35" ry="5.5" fill="#5A3624" />
          {Array.from({ length: 24 }, (_, i) => (
            <circle key={i} cx={70 + ((i * 37) % 60)} cy={yTop + 2 + ((i * 13) % 6)} r=".9" fill="#7A4E36" />
          ))}
          <path d="M98,58 l6,-14 l5,13 z" fill="#2E1A12" />
        </g>
      )}
      {top === 'berry' && (
        <g>
          <path d="M84,62 c-4,-10 10,-14 16,-8 c6,-6 20,-2 16,8 z" fill="#FBF4EA" />
          <Strawberry x={100} y={50} s={1.05} />
          <Blueberry x={114} y={58} s={0.8} />
          <path d="M84,56 q-2,-9 8,-10 q0,8 -8,10 z" fill="#4E8A43" />
        </g>
      )}
      {top === 'cherry' && (
        <g>
          <path d="M80,63 c-2,-8 6,-12 12,-9 c2,-8 14,-8 16,0 c6,-3 14,1 12,9 z" fill="#F6EDE1" />
          <path d="M92,56 c3,-6 10,-8 16,-4" stroke="#EADCC9" strokeWidth="2" fill="none" />
          <Cherry x={102} y={50} s={1.05} />
        </g>
      )}
    </>
  )
}

function CroissantArt({ id }: { id: string }) {
  const seg = (x: number, y: number, rx: number, ry: number, rot: number, k: number) => (
    <g key={k} transform={`translate(${x} ${y}) rotate(${rot})`}>
      <ellipse rx={rx} ry={ry} fill={`url(#${id}-g)`} />
      <path d={`M${-rx * 0.7},${-ry * 0.2} Q0,${-ry * 0.9} ${rx * 0.7},${-ry * 0.2}`} stroke="#fff" strokeOpacity=".35" strokeWidth="2" fill="none" strokeLinecap="round" />
      <path d={`M${-rx},0 Q0,${ry * 0.5} ${rx},0`} stroke="#8E5223" strokeOpacity=".35" strokeWidth="1" fill="none" />
    </g>
  )
  return (
    <>
      <defs>
        <radialGradient id={`${id}-g`} cx="0.45" cy="0.3" r="0.85">
          <stop offset="0" stopColor="#F2C27A" />
          <stop offset="0.6" stopColor="#D58F41" />
          <stop offset="1" stopColor="#9C5A22" />
        </radialGradient>
      </defs>
      <Plate cx={100} cy={142} rx={86} ry={22} id={id} />
      {seg(40, 126, 13, 9, 50, 1)}
      {seg(160, 126, 13, 9, -50, 2)}
      {seg(56, 112, 18, 14, 35, 3)}
      {seg(144, 112, 18, 14, -35, 4)}
      {seg(76, 102, 22, 19, 18, 5)}
      {seg(124, 102, 22, 19, -18, 6)}
      {seg(100, 98, 25, 23, 0, 7)}
    </>
  )
}

function BunArt({ id }: { id: string }) {
  const pts: string[] = []
  for (let a = 0; a < Math.PI * 7; a += 0.15) {
    const r = 2 + a * 2.6
    pts.push(`${(100 + Math.cos(a) * r).toFixed(1)},${(104 + Math.sin(a) * r * 0.6).toFixed(1)}`)
  }
  return (
    <>
      <defs>
        <radialGradient id={`${id}-b`} cx="0.45" cy="0.35" r="0.8">
          <stop offset="0" stopColor="#EDC27E" />
          <stop offset="1" stopColor="#C37C38" />
        </radialGradient>
      </defs>
      <Plate cx={100} cy={142} rx={86} ry={22} id={id} />
      <path d="M40,104 L40,122 A60,30 0 0 0 160,122 L160,104 Z" fill="#B06A2C" />
      <ellipse cx="100" cy="104" rx="60" ry="34" fill={`url(#${id}-b)`} />
      <polyline points={pts.join(' ')} fill="none" stroke="#8A4E25" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" opacity=".85" />
      <path d="M52,92 C66,78 72,118 86,96 S108,112 116,90 S138,116 150,96" stroke="#FFF8EE" strokeWidth="5" fill="none" strokeLinecap="round" opacity=".92" />
      <path d="M60,116 C74,104 88,128 104,112 S130,124 142,110" stroke="#FFF8EE" strokeWidth="4" fill="none" strokeLinecap="round" opacity=".85" />
    </>
  )
}

function PuffArt({ id }: { id: string }) {
  const r = rng(9)
  return (
    <>
      <defs>
        <linearGradient id={`${id}-p`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#F0C07A" />
          <stop offset="1" stopColor="#C27833" />
        </linearGradient>
      </defs>
      <Plate cx={100} cy={142} rx={86} ry={22} id={id} />
      <path d="M100,70 L164,108 L100,146 L36,108 Z" fill="#A9652B" transform="translate(0 6)" />
      <path d="M100,70 L164,108 L100,146 L36,108 Z" fill={`url(#${id}-p)`} />
      {[0.3, 0.55, 0.8].map((k) => (
        <path key={k} d={`M${100 - 64 * k},${108} L100,${108 - 38 * k} L${100 + 64 * k},108`} fill="none" stroke="#fff" strokeOpacity=".22" strokeWidth="1.5" />
      ))}
      <path d="M100,74 L124,108 L100,92 L76,108 Z" fill="#E9AE62" />
      <ellipse cx="100" cy="110" rx="26" ry="14" fill="#7E1726" />
      <ellipse cx="100" cy="108" rx="22" ry="11" fill="#9E2234" />
      <ellipse cx="93" cy="104" rx="7" ry="3" fill="#fff" opacity=".3" />
      {Array.from({ length: 60 }, (_, i) => (
        <circle key={i} cx={60 + r() * 80} cy={86 + r() * 44} r={0.6 + r()} fill="#fff" opacity={0.6 + r() * 0.4} />
      ))}
    </>
  )
}

const RENDERERS: Record<string, (p: { art: Art; id: string }) => JSX.Element> = {
  cake: CakeArt,
  cheesecake: CheesecakeArt,
  eclair: EclairArt,
  potato: PotatoArt,
  macarons: MacaronsArt,
  tart: TartArt,
  jar: JarArt,
  croissant: CroissantArt,
  bun: BunArt,
  puff: PuffArt,
}

export function ArtBackdrop({ bg, className = '' }: { bg?: string; className?: string }) {
  const base = bg ?? '#F1E4D3'
  return (
    <div
      aria-hidden
      className={`absolute inset-0 ${className}`}
      style={{
        background: `radial-gradient(120% 90% at 50% 30%, ${shade(base, 0.45)} 0%, ${base} 55%, ${shade(base, -0.08)} 100%)`,
      }}
    />
  )
}

interface Props {
  art: Art
  imageUrl?: string | null
  alt: string
  className?: string
  /** Без фона — для наложения на собственный фон контейнера. */
  bare?: boolean
}

/** Изображение товара: фото (если загружено в админке) или демо-иллюстрация. */
export function ProductArt({ art, imageUrl, alt, className = '', bare = false }: Props) {
  const id = useId().replace(/:/g, '')
  const Renderer = RENDERERS[art.kind] ?? TartArt
  if (imageUrl) {
    return (
      <div className={`relative overflow-hidden ${className}`}>
        <img src={imageUrl} alt={alt} loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
      </div>
    )
  }
  return (
    <div className={`relative overflow-hidden ${className}`} role="img" aria-label={`${alt} — демо-иллюстрация`}>
      {!bare && <ArtBackdrop bg={art.bg} />}
      <svg viewBox="0 0 200 200" className="relative h-full w-full">
        <Renderer art={art} id={id} />
      </svg>
    </div>
  )
}
