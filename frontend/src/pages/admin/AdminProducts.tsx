import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api, ApiError, type Product } from '@/api'
import { useCategories } from '@/api/hooks'
import { ProductArt } from '@/components/art/ProductArt'
import { toast } from '@/components/toast'
import { ErrorBox, Skeleton } from '@/components/ui'
import { money } from '@/lib/format'
import { Toggle } from './shared'

function PriceEditor({ p, onSave }: { p: Product; onSave(price: number): void }) {
  const [edit, setEdit] = useState(false)
  const [v, setV] = useState(String(p.price))
  if (!edit)
    return (
      <button onClick={() => { setV(String(p.price)); setEdit(true) }} className="inline-flex items-center gap-1 rounded-lg px-1 py-0.5 text-[14px] font-bold tabular active:bg-muted" aria-label={`Изменить цену ${p.name}`}>
        {money(p.price)}{p.unit === 'kg' ? '/кг' : ''} <Pencil size={12} className="text-sub" />
      </button>
    )
  const save = () => {
    const n = Number(v)
    if (!Number.isInteger(n) || n < 1 || n > 1_000_000) return toast('Цена — целое число от 1 до 1 000 000 ₽', 'error')
    onSave(n)
    setEdit(false)
  }
  return (
    <span className="inline-flex items-center gap-1">
      <input autoFocus inputMode="numeric" value={v} onChange={(e) => setV(e.target.value.replace(/\D/g, '').slice(0, 7))} onKeyDown={(e) => e.key === 'Enter' && save()} aria-label="Новая цена" className="w-24 rounded-lg border border-accent bg-surface px-2 py-1 text-[14px] font-bold" />
      <button onClick={save} aria-label="Сохранить" className="grid h-8 w-8 place-items-center rounded-full bg-ok text-white"><Check size={15} /></button>
      <button onClick={() => setEdit(false)} aria-label="Отмена" className="grid h-8 w-8 place-items-center rounded-full bg-muted"><X size={15} /></button>
    </span>
  )
}

export default function AdminProducts() {
  const qc = useQueryClient()
  const { data: cats } = useCategories()
  const products = useQuery({ queryKey: ['admin', 'products'], queryFn: api.admin.products })
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null)
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['admin'] })
    qc.invalidateQueries({ queryKey: ['products'] })
    qc.invalidateQueries({ queryKey: ['product'] })
  }
  const update = useMutation({
    mutationFn: ({ id, data }: { id: number; data: Partial<Product> }) => api.admin.updateProduct(id, data),
    onSuccess: () => { refresh(); toast('Сохранено') },
    onError: (e) => toast(e instanceof ApiError ? e.message : 'Ошибка', 'error'),
  })
  const del = useMutation({
    mutationFn: (id: number) => api.admin.deleteProduct(id),
    onSuccess: () => { refresh(); setConfirmDelete(null); toast('Товар удалён') },
    onError: (e) => toast(e instanceof ApiError ? e.message : 'Ошибка', 'error'),
  })

  if (products.isLoading) return <div className="space-y-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-20" />)}</div>
  if (products.error) return <ErrorBox error={products.error} onRetry={() => products.refetch()} />

  return (
    <div>
      <Link to="/admin/products/new" className="btn-primary mb-5 h-12 w-full"><Plus size={18} /> Добавить товар</Link>
      {cats?.map((c) => {
        const list = products.data?.filter((p) => p.category_id === c.id) ?? []
        if (!list.length) return null
        return (
          <section key={c.id} className="mb-6">
            <h2 className="label">{c.name} · {list.length}</h2>
            <ul className="card divide-y divide-line overflow-hidden">
              {list.map((p) => (
                <li key={p.id} className="flex items-center gap-3 p-3">
                  <ProductArt art={p.art} imageUrl={p.image_url} alt={p.name} className={`h-14 w-14 shrink-0 rounded-xl ${p.is_available ? '' : 'opacity-40 grayscale'}`} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[14.5px] font-semibold">{p.name}</div>
                    <PriceEditor p={p} onSave={(price) => update.mutate({ id: p.id, data: { price } })} />
                  </div>
                  {confirmDelete === p.id ? (
                    <div className="flex items-center gap-1.5">
                      <button onClick={() => del.mutate(p.id)} className="h-9 rounded-full bg-berry px-3 text-[13px] font-bold text-white">Удалить</button>
                      <button onClick={() => setConfirmDelete(null)} className="grid h-9 w-9 place-items-center rounded-full bg-muted" aria-label="Отмена"><X size={15} /></button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1">
                      <div className="flex flex-col items-center">
                        <Toggle on={p.is_available} label={`Наличие: ${p.name}`} onChange={(v) => update.mutate({ id: p.id, data: { is_available: v } })} />
                        <span className="mt-0.5 text-[10px] text-sub">{p.is_available ? 'в наличии' : 'нет'}</span>
                      </div>
                      <Link to={`/admin/products/${p.id}`} className="grid h-9 w-9 place-items-center rounded-full text-sub active:bg-muted" aria-label="Редактировать"><Pencil size={16} /></Link>
                      <button onClick={() => setConfirmDelete(p.id)} className="grid h-9 w-9 place-items-center rounded-full text-sub active:bg-muted" aria-label="Удалить"><Trash2 size={16} /></button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )
      })}
    </div>
  )
}
