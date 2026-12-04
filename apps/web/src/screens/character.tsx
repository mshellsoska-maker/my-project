import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getItem, type Appearance } from '@parallel/shared';
import { useAction, useApi } from '../lib/hooks';
import { nameOf } from '../lib/names';
import { useStore } from '../lib/store';
import { deepLink, shareLink } from '../lib/telegram';
import { Avatar, Bar, Btn, Card, Empty, ItemIcon, Row, Sheet, Spinner, Tabs, fmt } from '../ui/kit';
import { Editor } from './Editor';

interface InvItem {
  itemId: string;
  qty: number;
  provenance: string;
}

function Inventory() {
  const { t } = useTranslation();
  const inv = useApi<{ items: InvItem[] }>('/inventory');
  const use = useAction<unknown, { itemId: string }>('POST', '/inventory/use', { invalidate: [['/inventory']], ok: '✓' });
  const [sel, setSel] = useState<string | null>(null);
  if (!inv.data) return <Spinner />;
  if (!inv.data.items.length) return <Empty />;
  const cur = inv.data.items.find((i) => i.itemId === sel);
  const def = cur ? getItem(cur.itemId) : undefined;
  return (
    <>
      <div className="grid grid-cols-5 gap-2">
        {inv.data.items.map((i) => (
          <button key={i.itemId} onClick={() => setSel(i.itemId)} className={`relative flex justify-center rounded-xl p-1.5 ${i.itemId === sel ? 'bg-accent/40 ring-2 ring-accent' : 'bg-white/5'}`}>
            <ItemIcon id={i.itemId} size={42} />
            <span className="absolute bottom-0 right-1 text-[10px] font-bold">{i.qty}</span>
          </button>
        ))}
      </div>
      {cur && def && (
        <Card className="mt-3">
          <div className="flex items-center gap-3">
            <ItemIcon id={cur.itemId} size={48} />
            <div className="flex-1">
              <div className="font-bold">{nameOf(cur.itemId)}</div>
              <div className="text-xs text-white/50">
                {nameOf(`cat_${def.category}`)} · {t(`inventory.provenance.${cur.provenance}`, { defaultValue: cur.provenance })} · ~{fmt(def.value)} PC
              </div>
            </div>
            {(def.category === 'food' || def.use === 'energy_full') && (
              <Btn small tone="mint" onClick={() => use.mutate({ itemId: cur.itemId })}>
                {t('inventory.use')}
              </Btn>
            )}
          </div>
        </Card>
      )}
    </>
  );
}

function Wardrobe() {
  const { t } = useTranslation();
  const me = useStore((s) => s.me);
  const inv = useApi<{ items: InvItem[] }>('/inventory');
  const [look, setLook] = useState<Appearance | null>(null);
  const save = useAction('PUT', '/characters/appearance', { ok: '✓' });
  const cur = look ?? me?.profile?.appearance;
  if (!cur) return <Spinner />;
  return (
    <>
      <div className="mb-3 flex justify-center rounded-2xl bg-gradient-to-b from-accent/30 to-transparent py-3">
        <Avatar look={cur} size={150} />
      </div>
      <Editor value={cur} onChange={setLook} ownedItems={inv.data?.items.map((i) => i.itemId) ?? []} />
      <Btn className="sticky bottom-0 mt-3 w-full" disabled={!look || save.isPending} onClick={() => save.mutate({ appearance: look } as never, { onSuccess: () => setLook(null) })}>
        {t('common.save')}
      </Btn>
    </>
  );
}

function Profile() {
  const { t } = useTranslation();
  const me = useStore((s) => s.me);
  const p = me?.profile;
  if (!p) return <Spinner />;
  return (
    <>
      <div className="mb-3 flex items-center gap-4">
        <div className="rounded-2xl bg-gradient-to-b from-accent/40 to-transparent p-2">
          <Avatar look={p.appearance} size={110} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-xl font-black">{p.name}</div>
          {p.title && <div className="text-sm text-gold">{p.title}</div>}
          <div className="text-xs text-white/50">ID {p.publicId}</div>
          <div className="mt-2 text-sm">{t('common.lv', { n: p.level })}</div>
          <Bar value={p.xp - p.xpForCurrent} max={p.xpForNext - p.xpForCurrent} color="#fbbf24" />
          <div className="mt-1 text-[11px] text-white/50">
            {fmt(p.xp - p.xpForCurrent)} / {fmt(p.xpForNext - p.xpForCurrent)} XP
          </div>
        </div>
      </div>
      <Card>
        <Row label={t('hud.balance')} value={`${fmt(me?.wallet?.balance ?? 0)} PC`} />
        <Row label={t('hud.energy')} value={`${p.energy} / ${p.energyMax}`} />
        <Row label={t('work.profession')} value={p.profession ? `${nameOf(p.profession)} · ${t('common.lv', { n: p.professionLevel })}` : '—'} />
        {p.supporter && <Row label="⭐" value="Supporter" />}
      </Card>
      <Btn tone="ghost" className="mt-3 w-full" onClick={() => shareLink(p.name, deepLink(`player_${p.publicId}`))}>
        {t('common.share')}
      </Btn>
    </>
  );
}

export function CharacterScreen() {
  const { t } = useTranslation();
  const setTab = useStore((s) => s.setTab);
  const [tab, setT] = useState<'profile' | 'inventory' | 'wardrobe'>('profile');
  return (
    <Sheet title={t('nav.character')} onClose={() => setTab('world')} tall>
      <Tabs
        value={tab}
        onChange={setT}
        options={[
          { id: 'profile', label: t('nav.character') },
          { id: 'inventory', label: t('inventory.title') },
          { id: 'wardrobe', label: t('inventory.wardrobe') },
        ]}
      />
      {tab === 'profile' && <Profile />}
      {tab === 'inventory' && <Inventory />}
      {tab === 'wardrobe' && <Wardrobe />}
    </Sheet>
  );
}
