import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DEFAULT_CONFIG, ITEMS, getItem } from '@parallel/shared';
import { useAction, useApi } from '../lib/hooks';
import { nameOf } from '../lib/names';
import { useStore } from '../lib/store';
import { Btn, Card, Empty, ItemIcon, Num, Row, Sheet, Spinner, Tabs, fmt } from '../ui/kit';

interface InvDTO {
  items: { itemId: string; qty: number; provenance: string }[];
}

/** NPC shop inside a building: buy the catalogue, sell back what the shop accepts. */
export function ShopPanel({ buildingId }: { buildingId: number }) {
  const { t } = useTranslation();
  const shop = useApi<{ items: { itemId: string; price: number }[]; buys: { itemId: string; price: number }[] }>(`/shops/${buildingId}`);
  const inv = useApi<InvDTO>('/inventory');
  const [qty, setQty] = useState<Record<string, number>>({});
  const buy = useAction<{ total: number }, { itemId: string; qty: number }>('POST', `/shops/${buildingId}/buy`, { invalidate: [['/inventory']], idempotent: true, ok: (r) => `${t('market.bought')} −${fmt(r.total)} PC` });
  const sell = useAction<{ total: number }, { itemId: string; qty: number }>('POST', `/shops/${buildingId}/sell`, { invalidate: [['/inventory'], [`/shops/${buildingId}`]], idempotent: true, ok: (r) => `+${fmt(r.total ?? 0)} PC` });
  if (!shop.data) return <Spinner />;
  return (
    <div className="mt-3">
      <h3 className="mb-2 font-bold">{t('building.shop')}</h3>
      {shop.data.items.map((i) => (
        <Card key={i.itemId} className="mb-2 flex items-center gap-3">
          <ItemIcon id={i.itemId} />
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-semibold">{nameOf(i.itemId)}</div>
            <div className="text-xs text-gold">{fmt(i.price)} PC</div>
          </div>
          <Num value={qty[i.itemId] ?? 1} onChange={(n) => setQty({ ...qty, [i.itemId]: n })} max={99} />
          <Btn small disabled={buy.isPending} onClick={() => buy.mutate({ itemId: i.itemId, qty: qty[i.itemId] ?? 1 })}>
            {t('common.buy')}
          </Btn>
        </Card>
      ))}
      {shop.data.buys.length > 0 && (
        <>
          <h3 className="mb-2 mt-4 font-bold">{t('common.sell')}</h3>
          {shop.data.buys.map((i) => {
            const have = inv.data?.items.find((x) => x.itemId === i.itemId)?.qty ?? 0;
            return (
              <Card key={i.itemId} className="mb-2 flex items-center gap-3">
                <ItemIcon id={i.itemId} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold">
                    {nameOf(i.itemId)} × {have}
                  </div>
                  <div className="text-xs text-mint">+{fmt(i.price)} PC</div>
                </div>
                <Btn small tone="mint" disabled={have <= 0 || sell.isPending} onClick={() => sell.mutate({ itemId: i.itemId, qty: have })}>
                  {t('common.sell')}
                </Btn>
              </Card>
            );
          })}
        </>
      )}
    </div>
  );
}

interface ListingDTO {
  id: number;
  itemId: string;
  qty: number;
  pricePerUnit: number;
  seller: { publicId: string | null; name: string; type: string };
  mine: boolean;
}

const CATEGORIES = ['', 'material', 'food', 'clothing', 'furniture', 'decoration', 'vehicle', 'tool', 'collectible'];

function Listings() {
  const { t } = useTranslation();
  const [cat, setCat] = useState('');
  const [sort, setSort] = useState<'new' | 'price'>('new');
  const path = `/market/listings?sort=${sort}${cat ? `&category=${cat}` : ''}`;
  const q = useApi<{ items: ListingDTO[] }>(path, { refetchInterval: 30_000 });
  const [qty, setQty] = useState<Record<number, number>>({});
  const buy = useAction<unknown, { id: number; qty: number }>('POST', (v) => `/market/listings/${v.id}/buy`, { invalidate: [[path], ['/inventory']], idempotent: true, ok: t('market.bought') });
  return (
    <>
      <div className="scroll mb-2 flex gap-1.5 overflow-x-auto">
        {CATEGORIES.map((c) => (
          <button key={c} onClick={() => setCat(c)} className={`shrink-0 rounded-full px-2.5 py-1 text-xs ${c === cat ? 'bg-white text-ink' : 'bg-white/10'}`}>
            {c ? nameOf(`cat_${c}`) : '★'}
          </button>
        ))}
        <button onClick={() => setSort(sort === 'new' ? 'price' : 'new')} className="ml-auto shrink-0 rounded-full bg-white/10 px-2.5 py-1 text-xs">
          {sort === 'new' ? '⏱' : '↑ PC'}
        </button>
      </div>
      {!q.data ? <Spinner /> : q.data.items.length === 0 && <Empty />}
      {q.data?.items.map((l) => (
        <Card key={l.id} className="mb-2 flex items-center gap-3">
          <ItemIcon id={l.itemId} />
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-semibold">
              {nameOf(l.itemId)} × {l.qty}
            </div>
            <div className="truncate text-xs text-white/50">
              <span className="text-gold">{fmt(l.pricePerUnit)} PC</span> · {l.seller.name}
            </div>
          </div>
          {!l.mine && (
            <>
              <Num value={Math.min(qty[l.id] ?? 1, l.qty)} onChange={(n) => setQty({ ...qty, [l.id]: n })} max={l.qty} />
              <Btn small disabled={buy.isPending} onClick={() => buy.mutate({ id: l.id, qty: Math.min(qty[l.id] ?? 1, l.qty) })}>
                {t('common.buy')}
              </Btn>
            </>
          )}
        </Card>
      ))}
    </>
  );
}

function Mine() {
  const { t } = useTranslation();
  const q = useApi<{ listings: ListingDTO[] }>('/market/mine');
  const cancel = useAction<unknown, { id: number }>('DELETE', (v) => `/market/listings/${v.id}`, { invalidate: [['/market/mine'], ['/inventory']], ok: '✓' });
  if (!q.data) return <Spinner />;
  if (!q.data.listings.length) return <Empty />;
  return (
    <>
      {q.data.listings.map((l) => (
        <Card key={l.id} className="mb-2 flex items-center gap-3">
          <ItemIcon id={l.itemId} />
          <div className="flex-1 text-sm">
            <div className="font-semibold">
              {nameOf(l.itemId)} × {l.qty}
            </div>
            <div className="text-xs text-gold">{fmt(l.pricePerUnit)} PC</div>
          </div>
          <Btn small tone="ghost" onClick={() => cancel.mutate({ id: l.id })}>
            {t('common.cancel')}
          </Btn>
        </Card>
      ))}
    </>
  );
}

function SellForm() {
  const { t } = useTranslation();
  const inv = useApi<InvDTO>('/inventory');
  const me = useStore((s) => s.me);
  const [itemId, setItemId] = useState<string | null>(null);
  const [qty, setQty] = useState(1);
  const [price, setPrice] = useState(0);
  const list = useAction('POST', '/market/listings', { invalidate: [['/market/mine'], ['/inventory']], idempotent: true, ok: t('market.listed') });
  const tradable = (inv.data?.items ?? []).filter((i) => getItem(i.itemId)?.tradable && i.qty > 0);
  const sel = tradable.find((i) => i.itemId === itemId);
  const def = itemId ? getItem(itemId) : undefined;
  if (!inv.data) return <Spinner />;
  if (!tradable.length) return <Empty />;
  return (
    <>
      <div className="mb-3 grid grid-cols-5 gap-2">
        {tradable.map((i) => (
          <button
            key={i.itemId}
            onClick={() => {
              setItemId(i.itemId);
              setQty(1);
              setPrice(getItem(i.itemId)?.value ?? 1);
            }}
            className={`relative flex justify-center rounded-xl p-1.5 ${i.itemId === itemId ? 'bg-accent/40 ring-2 ring-accent' : 'bg-white/5'}`}
          >
            <ItemIcon id={i.itemId} size={40} />
            <span className="absolute bottom-0 right-1 text-[10px] font-bold">{i.qty}</span>
          </button>
        ))}
      </div>
      {sel && def && (
        <Card>
          <div className="mb-2 font-semibold">{nameOf(sel.itemId)}</div>
          <Row label={t('common.qty')} value={<Num value={qty} onChange={setQty} max={sel.qty} />} />
          <Row label={t('market.pricePerUnit')} value={<Num value={price} onChange={setPrice} max={def.value * 5} />} />
          <Row label={t('common.total')} value={`${fmt(qty * price)} PC`} />
          <div className="mb-2 text-xs text-white/50">{t('market.fee', { p: DEFAULT_CONFIG.marketFeeBp / 100 })}</div>
          <Btn className="w-full" disabled={list.isPending} onClick={() => list.mutate({ itemId: sel.itemId, qty, pricePerUnit: price, asOrg: false } as never)}>
            {t('common.sell')}
          </Btn>
          {me?.profile?.orgId && (
            <Btn tone="ghost" small className="mt-2 w-full" onClick={() => list.mutate({ itemId: sel.itemId, qty, pricePerUnit: price, asOrg: true } as never)}>
              {t('more.org')}
            </Btn>
          )}
        </Card>
      )}
    </>
  );
}

const COMMODITIES = ITEMS.filter((i) => i.tradable && (i.category === 'material' || i.category === 'food')).map((i) => i.id);

function Exchange() {
  const { t } = useTranslation();
  const [itemId, setItemId] = useState(COMMODITIES[0] ?? 'wood');
  const path = `/exchange/${itemId}`;
  const q = useApi<{ value: number; bids: { price: number; qty: number }[]; asks: { price: number; qty: number }[]; history: { day: string; close: number }[]; mine: { id: number; side: string; price: number; qty_remaining: number }[] }>(path, { refetchInterval: 15_000 });
  const [side, setSide] = useState<'buy' | 'sell'>('buy');
  const [price, setPrice] = useState(0);
  const [qty, setQty] = useState(10);
  const place = useAction('POST', '/exchange/orders', { invalidate: [[path], ['/inventory']], idempotent: true, ok: '✓' });
  const cancel = useAction<unknown, { id: number }>('DELETE', (v) => `/exchange/orders/${v.id}`, { invalidate: [[path], ['/inventory']], ok: '✓' });
  const d = q.data;
  const p = price || d?.value || 1;
  const hist = d?.history ?? [];
  const maxH = Math.max(1, ...hist.map((h) => h.close));
  return (
    <>
      <select value={itemId} onChange={(e) => (setItemId(e.target.value), setPrice(0))} className="mb-3 w-full rounded-xl bg-white/10 px-3 py-2">
        {COMMODITIES.map((id) => (
          <option key={id} value={id} className="bg-ink">
            {nameOf(id)}
          </option>
        ))}
      </select>
      {!d ? (
        <Spinner />
      ) : (
        <>
          {hist.length > 1 && (
            <svg viewBox={`0 0 ${hist.length - 1} 40`} preserveAspectRatio="none" className="mb-3 h-16 w-full rounded-xl bg-white/5">
              <polyline fill="none" stroke="#3ac0a0" strokeWidth="0.15" vectorEffect="non-scaling-stroke" style={{ strokeWidth: 2 }} points={hist.map((h, i) => `${i},${40 - (h.close / maxH) * 36}`).join(' ')} />
            </svg>
          )}
          <div className="mb-3 grid grid-cols-2 gap-2 font-mono text-xs">
            <Card>
              <div className="mb-1 font-sans font-bold text-mint">{t('market.bids')}</div>
              {d.bids.length ? d.bids.map((b) => <div key={b.price} className="flex justify-between"><span>{b.price}</span><span>{b.qty}</span></div>) : '—'}
            </Card>
            <Card>
              <div className="mb-1 font-sans font-bold text-coral">{t('market.asks')}</div>
              {d.asks.length ? d.asks.map((b) => <div key={b.price} className="flex justify-between"><span>{b.price}</span><span>{b.qty}</span></div>) : '—'}
            </Card>
          </div>
          <Card className="mb-3">
            <Tabs value={side} onChange={setSide} options={[{ id: 'buy', label: t('common.buy') }, { id: 'sell', label: t('common.sell') }]} />
            <Row label={t('common.price')} value={<Num value={p} onChange={setPrice} max={d.value * 5} />} />
            <Row label={t('common.qty')} value={<Num value={qty} onChange={setQty} max={10000} />} />
            <Row label={t('common.total')} value={`${fmt(p * qty)} PC`} />
            <div className="mb-2 text-xs text-white/50">{t('market.fee', { p: 2 })}</div>
            <Btn tone={side === 'buy' ? 'mint' : 'danger'} className="w-full" disabled={place.isPending} onClick={() => place.mutate({ itemId, side, price: p, qty } as never)}>
              {side === 'buy' ? t('common.buy') : t('common.sell')}
            </Btn>
          </Card>
          {d.mine.map((o) => (
            <Card key={o.id} className="mb-2 flex items-center justify-between text-sm">
              <span className={o.side === 'buy' ? 'text-mint' : 'text-coral'}>
                {o.side === 'buy' ? t('common.buy') : t('common.sell')} {o.qty_remaining} @ {o.price}
              </span>
              <Btn small tone="ghost" onClick={() => cancel.mutate({ id: o.id })}>
                {t('common.cancel')}
              </Btn>
            </Card>
          ))}
        </>
      )}
    </>
  );
}

export function MarketScreen() {
  const { t } = useTranslation();
  const setTab = useStore((s) => s.setTab);
  const exchangeOn = useStore((s) => s.me?.flags.exchange);
  const [tab, setT] = useState<'list' | 'mine' | 'sell' | 'exchange'>('list');
  const opts = [
    { id: 'list' as const, label: t('market.listings') },
    { id: 'mine' as const, label: t('market.mine') },
    { id: 'sell' as const, label: t('market.sellItem') },
    ...(exchangeOn ? [{ id: 'exchange' as const, label: t('market.exchange') }] : []),
  ];
  return (
    <Sheet title={t('nav.market')} onClose={() => setTab('world')} tall>
      <Tabs value={tab} onChange={setT} options={opts} />
      {tab === 'list' && <Listings />}
      {tab === 'mine' && <Mine />}
      {tab === 'sell' && <SellForm />}
      {tab === 'exchange' && <Exchange />}
    </Sheet>
  );
}
