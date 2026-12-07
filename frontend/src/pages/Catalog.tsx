import clsx from 'clsx'
import { AnimatePresence, motion } from 'framer-motion'
import { Heart, Search, SearchX, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useCategories, useProducts } from '@/api/hooks'
import { ProductCard } from '@/components/ProductCard'
import { Empty, ErrorBox, PageHeader, Skeleton } from '@/components/ui'
import { usePrefs } from '@/store/prefs'
import { haptic } from '@/lib/telegram'

export default function Catalog() {
  const [params, setParams] = useSearchParams()
  const category = params.get('c') ?? ''
  const [q, setQ] = useState(params.get('q') ?? '')
  const [debounced, setDebounced] = useState(q)
  const input = useRef<HTMLInputElement>(null)
  const favorites = usePrefs((s) => s.favorites)
  const cats = useCategories()
  const isFav = category === 'fav'
  const products = useProducts({ category: isFav ? undefined : category || undefined, q: debounced.trim() || undefined })

  useEffect(() => {
    const t = setTimeout(() => setDebounced(q), 250)
    return () => clearTimeout(t)
  }, [q])

  useEffect(() => {
    if (params.get('focus')) {
      input.current?.focus()
      params.delete('focus')
      setParams(params, { replace: true })
    }
  }, [params, setParams])

  const pick = (slug: string) => {
    haptic.select()
    const next = new URLSearchParams(params)
    if (slug) next.set('c', slug)
    else next.delete('c')
    setParams(next, { replace: true })
  }

  const list = (products.data ?? []).filter((p) => !isFav || favorites.includes(p.id))
  const chips = [{ slug: '', name: 'Все' }, ...(cats.data ?? []), { slug: 'fav', name: 'Избранное' }]

  return (
    <div className="pb-6">
      <PageHeader title="Каталог" back={false} />
      <label className="relative mb-4 block">
        <Search size={19} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-sub" />
        <input
          ref={input}
          value={q}
          onChange={(e) => setQ(e.target.value.slice(0, 60))}
          type="search"
          enterKeyHint="search"
          placeholder="Поиск по каталогу"
          aria-label="Поиск по каталогу"
          className="field h-[52px] pl-11 pr-11 shadow-card [&::-webkit-search-cancel-button]:hidden"
        />
        {q && (
          <button aria-label="Очистить" onClick={() => setQ('')} className="absolute right-3 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-full bg-muted text-sub">
            <X size={15} />
          </button>
        )}
      </label>

      <div className="no-scrollbar -mx-5 mb-5 flex gap-2 overflow-x-auto px-5">
        {chips.map((c) => (
          <button key={c.slug} onClick={() => pick(c.slug)} className={clsx('chip', category === c.slug && 'chip-on')}>
            {c.slug === 'fav' && <Heart size={14} fill={category === 'fav' ? 'currentColor' : 'none'} />}
            {c.name}
          </button>
        ))}
      </div>

      {products.isError && <ErrorBox error={products.error} onRetry={() => products.refetch()} />}
      {products.isLoading && (
        <div className="grid grid-cols-2 gap-3">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="aspect-[3/4.4]" />
          ))}
        </div>
      )}
      {products.isSuccess && list.length === 0 && (
        isFav ? (
          <Empty icon={<Heart size={30} />} title="Пока пусто" text="Нажмите на сердечко в карточке товара, чтобы сохранить его здесь." />
        ) : (
          <Empty icon={<SearchX size={30} />} title="Ничего не нашли" text="Попробуйте другой запрос или загляните в конструктор тортов." />
        )
      )}
      <motion.div layout className="grid grid-cols-2 gap-3">
        <AnimatePresence mode="popLayout">
          {list.map((p, i) => (
            <motion.div key={p.id} layout initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1, transition: { delay: Math.min(i, 8) * 0.03 } }} exit={{ opacity: 0, scale: 0.96 }}>
              <ProductCard p={p} />
            </motion.div>
          ))}
        </AnimatePresence>
      </motion.div>
    </div>
  )
}
