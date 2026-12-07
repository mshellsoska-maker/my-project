import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ImagePlus, Loader2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { api, ApiError, type ProductInput, type Unit } from '@/api'
import { useCategories } from '@/api/hooks'
import { ProductArt } from '@/components/art/ProductArt'
import { toast } from '@/components/toast'
import { Segmented, Skeleton } from '@/components/ui'
import { Toggle } from './shared'

const KINDS: [string, string][] = [
  ['cake', 'Торт'], ['cheesecake', 'Чизкейк'], ['eclair', 'Эклер'], ['tart', 'Тарталетка'], ['macarons', 'Макарон'],
  ['jar', 'Десерт в стакане'], ['potato', 'Пирожное'], ['croissant', 'Круассан'], ['bun', 'Булочка'], ['puff', 'Слойка'],
]

const EMPTY = { name: '', category_id: 0, unit: 'pcs' as Unit, price: '', weight: '', lead_days: '0', description: '', composition: '', tags: '', image_url: '', is_available: true, kind: 'tart' }

export default function AdminProductForm() {
  const { id } = useParams()
  const isNew = !id || id === 'new'
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { data: cats } = useCategories()
  const existing = useQuery({ queryKey: ['admin', 'product', id], queryFn: () => api.product(id!), enabled: !isNew })
  const [f, setF] = useState(EMPTY)
  const fileRef = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)

  useEffect(() => {
    const p = existing.data
    if (p) setF({ name: p.name, category_id: p.category_id, unit: p.unit, price: String(p.price), weight: p.weight ?? '', lead_days: String(p.lead_days), description: p.description, composition: p.composition, tags: p.tags.join(', '), image_url: p.image_url ?? '', is_available: p.is_available, kind: p.art.kind })
  }, [existing.data])
  useEffect(() => {
    if (isNew && cats?.length && !f.category_id) setF((s) => ({ ...s, category_id: cats[0].id }))
  }, [cats, isNew, f.category_id])

  const save = useMutation({
    mutationFn: (data: ProductInput) => (isNew ? api.admin.createProduct(data) : api.admin.updateProduct(Number(id), data)),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin'] })
      qc.invalidateQueries({ queryKey: ['products'] })
      qc.invalidateQueries({ queryKey: ['product'] })
      toast(isNew ? 'Товар добавлен' : 'Изменения сохранены')
      navigate('/admin/products')
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : 'Ошибка сохранения', 'error'),
  })

  if (!isNew && existing.isLoading) return <Skeleton className="h-96" />
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((s) => ({ ...s, [k]: v }))
  const art = { ...(existing.data?.art ?? {}), kind: f.kind, bg: (existing.data?.art.bg as string | undefined) ?? '#F1E4D3' }

  const upload = async (file: File) => {
    setUploading(true)
    try {
      const { url } = await api.admin.upload(file)
      set('image_url', url)
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Не удалось загрузить', 'error')
    } finally {
      setUploading(false)
    }
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const price = Number(f.price)
    if (f.name.trim().length < 2) return toast('Название — минимум 2 символа', 'error')
    if (!Number.isInteger(price) || price < 1) return toast('Укажите цену в рублях', 'error')
    save.mutate({
      category_id: Number(f.category_id),
      name: f.name.trim(),
      unit: f.unit,
      price,
      weight: f.weight.trim() || null,
      lead_days: Math.min(30, Math.max(0, Number(f.lead_days) || 0)),
      description: f.description.trim(),
      composition: f.composition.trim(),
      tags: f.tags.split(',').map((t) => t.trim()).filter(Boolean).slice(0, 5),
      image_url: f.image_url || null,
      is_available: f.is_available,
      ...(isNew ? { art } : {}),
    })
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <h2 className="h-display text-[28px]">{isNew ? 'Новый товар' : 'Редактирование'}</h2>

      <div className="flex items-center gap-4">
        <div className="relative">
          <ProductArt art={art} imageUrl={f.image_url || null} alt="Превью" className="h-28 w-28 rounded-3xl" />
          {f.image_url && (
            <button type="button" onClick={() => set('image_url', '')} className="absolute -right-2 -top-2 grid h-7 w-7 place-items-center rounded-full bg-ink text-bg" aria-label="Убрать фото"><X size={14} /></button>
          )}
        </div>
        <div className="flex-1 space-y-2">
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
          <button type="button" onClick={() => fileRef.current?.click()} className="btn-ghost h-11 w-full text-sm">
            {uploading ? <Loader2 size={16} className="animate-spin" /> : <ImagePlus size={16} />} Загрузить фото
          </button>
          {!f.image_url && (
            <select value={f.kind} onChange={(e) => set('kind', e.target.value)} className="field h-11 py-0 text-sm" aria-label="Демо-иллюстрация" disabled={!isNew}>
              {KINDS.map(([k, l]) => <option key={k} value={k}>Иллюстрация: {l}</option>)}
            </select>
          )}
        </div>
      </div>

      <div>
        <label className="label" htmlFor="name">Название</label>
        <input id="name" value={f.name} onChange={(e) => set('name', e.target.value.slice(0, 120))} className="field" required />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="cat">Категория</label>
          <select id="cat" value={f.category_id} onChange={(e) => set('category_id', Number(e.target.value))} className="field">
            {cats?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div>
          <span className="label">Продаётся</span>
          <Segmented value={f.unit} onChange={(v) => set('unit', v)} options={[{ value: 'pcs', label: 'шт.' }, { value: 'kg', label: 'на вес' }]} />
        </div>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <div>
          <label className="label" htmlFor="price">Цена{f.unit === 'kg' ? '/кг' : ''}, ₽</label>
          <input id="price" inputMode="numeric" value={f.price} onChange={(e) => set('price', e.target.value.replace(/\D/g, '').slice(0, 7))} className="field" required />
        </div>
        <div>
          <label className="label" htmlFor="weight">Вес/шт.</label>
          <input id="weight" value={f.weight} onChange={(e) => set('weight', e.target.value.slice(0, 32))} placeholder="80 г" className="field" />
        </div>
        <div>
          <label className="label" htmlFor="lead">Срок, дн.</label>
          <input id="lead" inputMode="numeric" value={f.lead_days} onChange={(e) => set('lead_days', e.target.value.replace(/\D/g, '').slice(0, 2))} className="field" />
        </div>
      </div>
      <div>
        <label className="label" htmlFor="desc">Описание</label>
        <textarea id="desc" rows={3} value={f.description} onChange={(e) => set('description', e.target.value.slice(0, 1000))} className="field resize-none" />
      </div>
      <div>
        <label className="label" htmlFor="comp">Состав</label>
        <textarea id="comp" rows={2} value={f.composition} onChange={(e) => set('composition', e.target.value.slice(0, 1000))} className="field resize-none" />
      </div>
      <div>
        <label className="label" htmlFor="tags">Метки через запятую</label>
        <input id="tags" value={f.tags} onChange={(e) => set('tags', e.target.value.slice(0, 120))} placeholder="хит, новинка" className="field" />
      </div>
      <div className="card flex items-center justify-between p-4">
        <span className="font-semibold">В наличии</span>
        <Toggle on={f.is_available} label="В наличии" onChange={(v) => set('is_available', v)} />
      </div>
      <button type="submit" disabled={save.isPending} className="btn-primary w-full">
        {save.isPending && <Loader2 size={18} className="animate-spin" />} Сохранить
      </button>
    </form>
  )
}
