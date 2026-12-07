import { motion } from 'framer-motion'
import { Plus } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import type { Product } from '@/api/types'
import { ProductArt } from './art/ProductArt'
import { Price } from './ui'
import { useCart } from '@/store/cart'
import { haptic } from '@/lib/telegram'
import { toast } from './toast'

export function ProductCard({ p, wide = false }: { p: Product; wide?: boolean }) {
  const add = useCart((s) => s.addProduct)
  const navigate = useNavigate()
  const quickAdd = (e: React.MouseEvent) => {
    e.preventDefault()
    if (p.unit === 'kg') return navigate(`/product/${p.id}`) // для тортов нужно выбрать вес
    add(p, 1, null)
    haptic.tap()
    toast(`«${p.name}» в корзине`)
  }
  return (
    <motion.div whileTap={{ scale: 0.98 }} className={wide ? 'w-[168px] shrink-0' : ''}>
      <Link to={`/product/${p.id}`} className="card group block overflow-hidden" aria-label={p.name}>
        <div className="relative">
          <ProductArt art={p.art} imageUrl={p.image_url} alt={p.name} className="aspect-square" />
          {p.tags[0] && <span className="absolute left-2.5 top-2.5 rounded-full bg-surface/90 px-2.5 py-1 text-[11px] font-bold lowercase text-accent backdrop-blur">{p.tags[0]}</span>}
          {!p.is_available && (
            <span className="absolute inset-0 grid place-items-center bg-bg/55 text-sm font-bold text-ink backdrop-blur-[2px]">Нет в наличии</span>
          )}
        </div>
        <div className="flex items-end gap-2 p-3 pt-2.5">
          <div className="min-w-0 flex-1">
            <h3 className="line-clamp-2 min-h-[2.5em] text-[14.5px] font-semibold leading-tight">{p.name}</h3>
            <div className="mt-1.5 text-[14px] font-bold">
              {p.unit === 'kg' ? <Price value={p.price} suffix="/кг" demo={false} /> : <Price value={p.price} demo={false} />}
            </div>
            <div className="truncate text-[12px] text-sub">
              <span className="font-semibold text-caramel">демо-цена</span> · {p.unit === 'kg' ? 'от 1 кг' : p.weight}
            </div>
          </div>
          {p.is_available && (
            <button onClick={quickAdd} aria-label={p.unit === 'kg' ? 'Выбрать вес' : 'В корзину'} className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-accent text-accent-ink shadow-card transition active:scale-90">
              <Plus size={18} strokeWidth={2.6} />
            </button>
          )}
        </div>
      </Link>
    </motion.div>
  )
}
