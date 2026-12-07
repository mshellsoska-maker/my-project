import { motion } from 'framer-motion'
import { ArrowRight, ChevronRight, Info, MapPin, Search } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { useCategories, useConfig, useMe, useProducts } from '@/api/hooks'
import { ProductArt } from '@/components/art/ProductArt'
import { CakeBuilderArt } from '@/components/art/CakeBuilderArt'
import { ProductCard } from '@/components/ProductCard'
import { DemoNotice, ErrorBox, Skeleton } from '@/components/ui'
import { tgUser } from '@/lib/telegram'

function greeting() {
  const h = new Date().getHours()
  if (h < 5) return 'Доброй ночи'
  if (h < 12) return 'Доброе утро'
  if (h < 18) return 'Добрый день'
  return 'Добрый вечер'
}

const fade = (i: number) => ({ initial: { opacity: 0, y: 14 }, animate: { opacity: 1, y: 0 }, transition: { delay: i * 0.05, duration: 0.4, ease: [0.2, 0.7, 0.2, 1] } })

export default function Home() {
  const navigate = useNavigate()
  const { data: cfg } = useConfig()
  const { data: me } = useMe()
  const cats = useCategories()
  const products = useProducts()
  const name = tgUser()?.first_name || (me?.via_telegram ? me.first_name : '')
  const all = products.data ?? []
  const hits = all.filter((p) => p.tags.includes('хит'))
  const bakery = all.filter((p) => p.category_slug === 'bakery' || p.category_slug === 'desserts').slice(0, 4)

  return (
    <div className="pb-6">
      <header className="flex items-center justify-between pb-4 pt-[max(env(safe-area-inset-top),16px)]">
        <div>
          <div className="h-display text-[32px] text-accent">Ладушкоff</div>
          <div className="-mt-0.5 text-[12px] font-semibold uppercase tracking-[0.16em] text-sub">пекарня · кондитерская</div>
        </div>
        <Link to="/about" aria-label="О кондитерской" className="grid h-11 w-11 place-items-center rounded-full bg-surface text-ink shadow-card active:scale-95">
          <Info size={20} />
        </Link>
      </header>

      <motion.p {...fade(0)} className="mb-3 text-[15px] text-sub">
        {greeting()}{name ? `, ${name}` : ''}! Что порадует вас сегодня?
      </motion.p>

      <motion.button {...fade(1)} onClick={() => navigate('/catalog?focus=1')} className="mb-5 flex h-[52px] w-full items-center gap-3 rounded-2xl border border-line bg-surface px-4 text-left text-sub shadow-card active:scale-[0.99]">
        <Search size={19} /> Торты, эклеры, круассаны…
      </motion.button>

      {cfg && (
        <motion.div {...fade(2)}>
          <Link to="/constructor" className="relative mb-7 block overflow-hidden rounded-4xl bg-[#2B1D16] p-5 pr-0 text-[#FBF3E6] shadow-lift">
            <div aria-hidden className="absolute inset-0 bg-[radial-gradient(90%_120%_at_85%_40%,#6B4632_0%,transparent_60%)]" />
            <div className="relative flex items-center">
              <div className="z-10 w-[58%]">
                <div className="mb-2 text-[11px] font-bold uppercase tracking-[0.18em] text-[#D9A46C]">Конструктор</div>
                <h2 className="h-display mb-2 text-[30px]">Соберите торт своей мечты</h2>
                <p className="mb-4 text-[13px] leading-snug text-[#E9DCCB]/80">Бисквит, начинка, покрытие, декор и надпись — с ценой сразу.</p>
                <span className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[#D9A46C] px-4 text-[13px] font-bold text-[#2B1D16]">
                  Собрать торт <ArrowRight size={15} />
                </span>
              </div>
              <div className="-my-4 -ml-6 h-[190px] w-[56%] shrink-0">
                <CakeBuilderArt cfg={cfg.constructor} value={{ size: 's3', sponge: 'chocolate', filling: 'cherry', coating: 'chocolate', decor: ['berries'], inscription: '' }} />
              </div>
            </div>
          </Link>
        </motion.div>
      )}

      <motion.section {...fade(3)} className="mb-7">
        <h2 className="h-display mb-3 text-[26px]">Категории</h2>
        <div className="grid grid-cols-4 gap-2.5">
          {cats.isLoading && Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="aspect-[3/4]" />)}
          {cats.data?.map((c) => {
            const sample = all.find((p) => p.category_slug === c.slug)
            return (
              <Link key={c.id} to={`/catalog?c=${c.slug}`} className="group flex flex-col items-center gap-1.5 active:scale-95">
                <div className="card aspect-square w-full overflow-hidden">
                  {sample ? <ProductArt art={sample.art} imageUrl={sample.image_url} alt={c.name} className="h-full w-full scale-110" /> : <Skeleton className="h-full w-full" />}
                </div>
                <span className="text-[12.5px] font-semibold">{c.name}</span>
              </Link>
            )
          })}
        </div>
      </motion.section>

      {products.isError && <ErrorBox error={products.error} onRetry={() => products.refetch()} />}

      <motion.section {...fade(4)} className="mb-7">
        <div className="mb-3 flex items-end justify-between">
          <h2 className="h-display text-[26px]">Хиты</h2>
          <Link to="/catalog" className="flex items-center text-sm font-semibold text-accent">
            Все <ChevronRight size={16} />
          </Link>
        </div>
        <div className="no-scrollbar -mx-5 flex gap-3 overflow-x-auto px-5 pb-2">
          {products.isLoading && Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-[260px] w-[168px] shrink-0" />)}
          {hits.map((p) => (
            <ProductCard key={p.id} p={p} wide />
          ))}
        </div>
      </motion.section>

      <motion.section {...fade(5)} className="mb-7">
        <h2 className="h-display mb-3 text-[26px]">К утреннему кофе</h2>
        <div className="grid grid-cols-2 gap-3">
          {bakery.map((p) => (
            <ProductCard key={p.id} p={p} />
          ))}
        </div>
      </motion.section>

      {cfg && (
        <Link to="/about" className="card mb-5 flex items-center gap-3 p-4 active:scale-[0.99]">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-accent/10 text-accent">
            <MapPin size={20} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-semibold">Самовывоз</span>
            <span className="block truncate text-[13px] text-sub">{cfg.shop.address}, {cfg.shop.district}</span>
          </span>
          <ChevronRight size={18} className="text-sub" />
        </Link>
      )}
      <DemoNotice />
    </div>
  )
}
