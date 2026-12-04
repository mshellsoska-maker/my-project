import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { Bell, Building2, Crown, Flag, Gem, HelpCircle, Landmark, Medal, Rocket, Settings, Shield, Sparkles, Trophy, Users, Wallet, Hammer, ArrowLeftRight, Briefcase, Home, Store, MessageCircle } from 'lucide-react';
import { BOOST_PCT, FOUNDER_CAPITAL, LanguageSchema, VIP_PERKS, type BoostKind, type LedgerRowDTO, type NotificationDTO, type PlayerSettings, type ProductContents, type ProjectDTO } from '@parallel/shared';
import { post } from '../lib/api';
import { refreshMe, useAction, useApi } from '../lib/hooks';
import { setLanguage } from '../lib/i18n';
import { nameOf } from '../lib/names';
import { bus, useStore } from '../lib/store';
import { cityIcons, getPref, perfOverlay, setCityIcons, setPerfOverlay, setPref, type QualityPref } from '../game/quality';
import { openInvoice } from '../lib/telegram';
import { showTutorial } from '../ui/Tutorial';
import { Bar, Btn, Card, Empty, Input, Num, Row, Sheet, Spinner, Tabs, duration, fmt } from '../ui/kit';
import { serverNow } from '../lib/api';

const human = (s: string) => s.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
const when = (ms: number) => new Date(ms).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

export function MoreScreen() {
  const { t } = useTranslation();
  const setTab = useStore((s) => s.setTab);
  const open = useStore((s) => s.open);
  const me = useStore((s) => s.me);
  const items: { id: string; icon: typeof Bell; label: string; badge?: number; hidden?: boolean }[] = [
    { id: 'bank', icon: Wallet, label: t('more.bank') },
    { id: 'properties', icon: Building2, label: t('more.properties') },
    { id: 'homes', icon: Home, label: t('more.homes') },
    { id: 'business', icon: Store, label: t('more.business') },
    { id: 'projects', icon: Hammer, label: t('more.projects') },
    { id: 'org', icon: Briefcase, label: t('more.org') },
    { id: 'cities', icon: Landmark, label: t('more.cities') },
    { id: 'rankings', icon: Trophy, label: t('more.rankings') },
    { id: 'season', icon: Sparkles, label: t('more.season'), badge: me?.pendingRewards },
    { id: 'championships', icon: Medal, label: t('more.championships'), hidden: !me?.flags.championships },
    { id: 'friends', icon: Users, label: t('more.friends'), hidden: !me?.flags.friends },
    { id: 'chats', icon: MessageCircle, label: t('chat.list'), badge: me?.unreadChats },
    { id: 'trades', icon: ArrowLeftRight, label: t('more.trades') },
    { id: 'notifications', icon: Bell, label: t('more.notifications'), badge: me?.unreadNotifications },
    { id: 'premium', icon: Gem, label: t('more.premium') },
    { id: 'settings', icon: Settings, label: t('more.settings') },
    { id: 'help', icon: HelpCircle, label: t('more.help') },
  ];
  return (
    <Sheet title={t('nav.more')} onClose={() => setTab('world')} tall>
      <div className="grid grid-cols-3 gap-2">
        {items
          .filter((i) => !i.hidden)
          .map((i) => (
            <button key={i.id} onClick={() => open({ kind: 'screen', screen: i.id })} className="relative flex flex-col items-center gap-1.5 rounded-2xl bg-white/[0.06] px-1 py-3 active:bg-white/10">
              <i.icon size={24} className="text-accent" />
              <span className="text-center text-xs font-semibold leading-tight">{i.label}</span>
              {!!i.badge && <span className="absolute right-2 top-2 rounded-full bg-coral px-1.5 text-[10px] font-bold">{i.badge}</span>}
            </button>
          ))}
      </div>
      {me?.user.isAdmin && (
        <a href="/admin/" className="mt-4 flex items-center justify-center gap-2 rounded-2xl bg-white/5 py-3 text-sm text-white/60">
          <Shield size={16} /> {t('more.admin')}
        </a>
      )}
    </Sheet>
  );
}

// ---------------- Bank ----------------

export function BankScreen() {
  const { t } = useTranslation();
  const q = useApi<{ balance: number; savings: number; history: LedgerRowDTO[] }>('/bank');
  const [amount, setAmount] = useState(100);
  const [to, setTo] = useState('');
  const savings = useAction<unknown, { direction: string; amount: number }>('POST', '/bank/savings', { invalidate: [['/bank']], idempotent: true, ok: '✓' });
  const transfer = useAction('POST', '/bank/transfer', { invalidate: [['/bank']], idempotent: true, ok: '✓' });
  const d = q.data;
  if (!d) return <Spinner />;
  return (
    <>
      <div className="mb-3 grid grid-cols-2 gap-2">
        <Card className="bg-gradient-to-br from-accent/40 to-transparent">
          <div className="text-xs text-white/60">{t('bank.main')}</div>
          <div className="text-xl font-black">{fmt(d.balance)}</div>
        </Card>
        <Card className="bg-gradient-to-br from-mint/30 to-transparent">
          <div className="text-xs text-white/60">{t('bank.savings')}</div>
          <div className="text-xl font-black">{fmt(d.savings)}</div>
        </Card>
      </div>
      <Card className="mb-3">
        <Row label="PC" value={<Num value={amount} onChange={setAmount} max={10_000_000} />} />
        <div className="mt-2 grid grid-cols-2 gap-2">
          <Btn small tone="mint" onClick={() => savings.mutate({ direction: 'deposit', amount })}>
            {t('bank.deposit')}
          </Btn>
          <Btn small tone="ghost" onClick={() => savings.mutate({ direction: 'withdraw', amount })}>
            {t('bank.withdraw')}
          </Btn>
        </div>
        <p className="mt-2 text-xs text-white/50">{t('bank.interest')}</p>
      </Card>
      <Card className="mb-3">
        <div className="mb-2 font-semibold">{t('bank.transfer')}</div>
        <Input placeholder={t('bank.to')} value={to} onChange={(e) => setTo(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} maxLength={10} />
        <Btn small className="mt-2 w-full" disabled={to.length < 6 || transfer.isPending} onClick={() => transfer.mutate({ toPlayer: to, amount, memo: 'gift' } as never)}>
          {t('bank.transfer')} {fmt(amount)} PC
        </Btn>
      </Card>
      <h3 className="mb-2 font-bold">{t('bank.history')}</h3>
      {d.history.length === 0 && <Empty />}
      {d.history.map((h) => (
        <div key={h.id} className="flex items-center justify-between border-b border-white/5 py-2 text-sm">
          <div>
            <div>{human(h.type)}</div>
            <div className="text-[11px] text-white/40">
              {when(h.createdAt)} {h.counterparty ? `· ${h.counterparty}` : ''} {h.memo ? `· ${h.memo}` : ''}
            </div>
          </div>
          <span className={h.direction === 'in' ? 'font-bold text-mint' : 'font-bold text-coral'}>
            {h.direction === 'in' ? '+' : '−'}
            {fmt(h.amount)}
          </span>
        </div>
      ))}
    </>
  );
}

// ---------------- Properties ----------------

interface PropBuilding {
  id: number;
  type: string;
  name: string | null;
  level: number;
  status: string;
  x: number;
  y: number;
  incomeReady: number;
  batch_complete_at: number | null;
}

export function PropertiesScreen() {
  const { t } = useTranslation();
  const open = useStore((s) => s.open);
  const focusOn = useStore((s) => s.focusOn);
  const close = useStore((s) => s.close);
  const q = useApi<{ plots: { id: number; x: number; y: number; w: number; d: number; status: string }[]; buildings: PropBuilding[]; home: number | null }>('/properties');
  const collect = useAction<unknown, { id: number }>('POST', (v) => `/buildings/${v.id}/collect`, { invalidate: [['/properties']], idempotent: true, ok: '✓' });
  if (!q.data) return <Spinner />;
  const { plots, buildings, home } = q.data;
  if (!plots.length && !buildings.length) return <Empty />;
  const show = (x: number, y: number) => {
    focusOn(x, y);
    close();
  };
  return (
    <>
      {buildings.map((b) => (
        <Card key={b.id} className="mb-2" onClick={() => open({ kind: 'building', id: b.id })}>
          <div className="flex items-center justify-between">
            <div>
              <div className="font-semibold">
                {b.id === home && '🏠 '}
                {b.name || nameOf(b.type)} <span className="text-xs text-white/50">{t('common.lv', { n: b.level })}</span>
              </div>
              <div className="text-xs text-white/50">
                {nameOf(b.type)} · {b.status === 'active' ? '✓' : t('building.underConstruction')}
                {b.batch_complete_at ? ` · ⚙ ${duration(b.batch_complete_at - serverNow())}` : ''}
              </div>
            </div>
            <div className="flex gap-1.5">
              {b.incomeReady > 0 && (
                <Btn
                  small
                  tone="gold"
                  onClick={() => {
                    collect.mutate({ id: b.id });
                  }}
                >
                  +{fmt(b.incomeReady)}
                </Btn>
              )}
            </div>
          </div>
        </Card>
      ))}
      {plots
        .filter((p) => !buildings.some((b) => b.x === p.x && b.y === p.y))
        .map((p) => (
          <Card key={p.id} className="mb-2 flex items-center justify-between" onClick={() => show(p.x, p.y)}>
            <span>
              {t('plot.title')} #{p.id} · {p.w}×{p.d}
            </span>
            <Btn small onClick={() => open({ kind: 'plot', id: p.id })}>
              {t('plot.build')}
            </Btn>
          </Card>
        ))}
    </>
  );
}

// ---------------- Projects ----------------

export function ProjectsScreen() {
  const { t } = useTranslation();
  const q = useApi<{ items: ProjectDTO[] }>('/projects', { refetchInterval: 30_000 });
  const open = useStore((s) => s.open);
  if (!q.data) return <Spinner />;
  if (!q.data.items.length) return <Empty />;
  return (
    <>
      {q.data.items.map((p) => {
        const req = p.requirements.reduce((a, r) => a + r.required, 0);
        const got = p.requirements.reduce((a, r) => a + Math.min(r.required, r.contributed), 0);
        return (
          <Card key={p.id} className="mb-2" onClick={() => (p.buildingId ? open({ kind: 'building', id: p.buildingId }) : open({ kind: 'screen', screen: 'project', param: p.id }))}>
            <div className="flex items-center justify-between">
              <span className="font-semibold">{p.title || nameOf(p.buildingType ?? p.kind)}</span>
              <span className="text-xs text-white/50">{p.status === 'building' && p.completeAt ? duration(p.completeAt - serverNow()) : t(`common.status`) + ': ' + p.status}</span>
            </div>
            <div className="mb-1 text-xs text-white/50">{p.owner.name ?? '—'}</div>
            <Bar value={got} max={req} color={p.status === 'building' ? '#fbbf24' : '#6366f1'} />
          </Card>
        );
      })}
    </>
  );
}

// ---------------- Notifications ----------------

export function NotificationsScreen() {
  const { t } = useTranslation();
  const q = useApi<{ items: NotificationDTO[] }>('/notifications');
  const read = useAction('POST', '/notifications/read', { invalidate: [['/notifications']] });
  if (!q.data) return <Spinner />;
  return (
    <>
      <Btn small tone="ghost" className="mb-3 w-full" onClick={() => read.mutate({} as never)}>
        {t('notif.markRead')}
      </Btn>
      {q.data.items.length === 0 && <Empty />}
      {q.data.items.map((n) => (
        <Card key={n.id} className={`mb-2 ${n.read ? 'opacity-60' : 'border-l-4 border-accent'}`}>
          <div className="flex justify-between text-sm font-semibold">
            <span>{t(`notif.k.${n.kind}`, { defaultValue: human(n.kind), ...n.payload })}</span>
            <span className="text-[11px] font-normal text-white/40">{when(n.createdAt)}</span>
          </div>
          {Object.keys(n.payload).length > 0 && (
            <div className="mt-0.5 truncate text-xs text-white/50">
              {Object.entries(n.payload)
                .filter(([, v]) => typeof v !== 'object')
                .map(([k, v]) => `${human(k)}: ${String(v)}`)
                .join(' · ')}
            </div>
          )}
        </Card>
      ))}
    </>
  );
}

// ---------------- Premium (Telegram Stars) ----------------

interface ProductRow {
  id: string;
  category: string;
  price_stars: number;
  contents: ProductContents;
  limits: { perUser?: number };
}
const STORE_TABS = ['all', 'vip', 'boost', 'founder', 'currency', 'items', 'style'] as const;
type StoreTab = (typeof STORE_TABS)[number];
const TAB_OF: Record<string, StoreTab> = { currency: 'currency', vip: 'vip', boost: 'boost', founder: 'founder', energy: 'items', speedup: 'items', resources: 'items', clothing: 'style', decorations: 'style', support: 'style' };

/** What a product gives, in plain words (every effect is fixed and shown before buying). */
function ProductLines({ c }: { c: ProductContents }) {
  const { t } = useTranslation();
  const lines: string[] = [];
  if (c.pc) lines.push(`${fmt(c.pc)} PC`);
  if (c.founder) lines.push(t('premium.founderLine', { pc: fmt(FOUNDER_CAPITAL) }));
  if (c.vipDays) lines.push(t('premium.vipDays', { n: c.vipDays }));
  for (const [k, h] of Object.entries(c.boosts ?? {})) lines.push(t('premium.boostLine', { what: t(`premium.boost.${k}`, { pct: BOOST_PCT[k as BoostKind] }), h }));
  const items = Object.entries(c.items ?? {})
    .map(([id, n]) => `${nameOf(id)} ×${n}`)
    .join(', ');
  if (items) lines.push(items);
  if (c.supporter) lines.push(t('premium.supporterLine'));
  return (
    <div className="text-xs leading-snug text-white/55">
      {lines.map((l) => (
        <div key={l}>{l}</div>
      ))}
    </div>
  );
}

function MyPerks() {
  const { t } = useTranslation();
  const me = useStore((s) => s.me);
  const open = useStore((s) => s.open);
  const p = me?.profile;
  if (!p) return null;
  const now = serverNow();
  const vip = (p.vipUntil ?? 0) > now;
  const boosts = (Object.entries(p.boosts ?? {}) as [BoostKind, number][]).filter(([, until]) => until > now);
  if (!vip && !boosts.length && !p.founderCredits) return null;
  return (
    <Card className="mb-3">
      <div className="mb-1 font-bold">{t('premium.yours')}</div>
      {vip && (
        <Row
          label={
            <span className="flex items-center gap-1.5">
              <Crown size={14} className="text-gold" /> VIP
            </span>
          }
          value={t('premium.until', { d: when(p.vipUntil!) })}
        />
      )}
      {boosts.map(([k, until]) => (
        <Row key={k} label={t(`premium.boost.${k}`, { pct: BOOST_PCT[k] })} value={duration(until - now)} />
      ))}
      {p.founderCredits > 0 && (
        <div className="mt-2 flex items-center justify-between gap-2 text-sm">
          <span>{t('premium.founderCredits', { n: p.founderCredits })}</span>
          <Btn small onClick={() => open({ kind: 'screen', screen: 'org' })}>
            {t('premium.foundOrg')}
          </Btn>
        </div>
      )}
    </Card>
  );
}

function VipPerks() {
  const { t } = useTranslation();
  const rows: [string, string][] = [
    [t('premium.perk.xp'), `+${VIP_PERKS.xpPct}%`],
    [t('premium.perk.pay'), `+${VIP_PERKS.payPct}%`],
    [t('premium.perk.energy'), `+${VIP_PERKS.energyMaxBonus}`],
    [t('premium.perk.regen'), `+${VIP_PERKS.regenPct}%`],
    [t('premium.perk.build'), `−${VIP_PERKS.buildPct}%`],
    [t('premium.perk.listings'), `+${VIP_PERKS.listingsBonus}`],
    [t('premium.perk.outfits'), String(VIP_PERKS.outfitSlots)],
  ];
  return (
    <Card className="mb-3">
      <div className="mb-1 flex items-center gap-1.5 font-bold">
        <Crown size={16} className="text-gold" /> {t('premium.vipTitle')}
      </div>
      {rows.map(([k, v]) => (
        <Row key={k} label={k} value={v} />
      ))}
      <div className="mt-1 text-[11px] text-white/45">{t('premium.vipNote')}</div>
    </Card>
  );
}

export function PremiumScreen() {
  const { t } = useTranslation();
  const toast = useStore((s) => s.toast);
  const isAdmin = useStore((s) => s.me?.user.isAdmin ?? false);
  const q = useApi<{ enabled: boolean; dailyCap: number; items: ProductRow[] }>('/premium/products');
  const orders = useApi<{ items: { id: string; product_id: string; status: string; created_at: number }[] }>('/premium/orders');
  const [tab, setTab] = useState<StoreTab>('all');
  const [busy, setBusy] = useState(false);
  if (!q.data) return <Spinner />;
  const buy = async (productId: string) => {
    setBusy(true);
    try {
      const r = await post<{ orderId: string; invoiceLink: string }>('/premium/orders', { productId });
      const status = await openInvoice(r.invoiceLink);
      // Fulfilment happens only on the server after Telegram's successful_payment; the UI just waits for it.
      toast(t(`premium.result.${status}`, { defaultValue: status }), status === 'paid' ? 'ok' : status === 'unsupported' || status === 'failed' ? 'err' : 'info');
      setTimeout(() => {
        void orders.refetch();
        void refreshMe().catch(() => undefined);
      }, 2500);
    } catch (e) {
      toast((e as Error).message, 'err');
    } finally {
      setBusy(false);
    }
  };
  const shown = q.data.items.filter((p) => tab === 'all' || TAB_OF[p.category] === tab);
  return (
    <>
      <MyPerks />
      <Card className="mb-3 text-xs text-white/60">
        {t('premium.note')} {t('premium.cap', { n: q.data.dailyCap })}
      </Card>
      {!q.data.enabled && (
        <Card className="mb-3 border-reward/30 bg-reward/10 text-sm">
          <div className="font-bold text-reward">{t('premium.disabled')}</div>
          <div className="mt-1 text-xs text-white/60">{t('premium.disabledHint')}</div>
          {isAdmin && (
            <a href="/admin/" className="mt-2 block rounded-[12px] bg-white/10 px-3 py-2 text-xs font-semibold">
              {t('premium.ownerHint')} →
            </a>
          )}
        </Card>
      )}
      <Tabs value={tab} onChange={setTab} options={STORE_TABS.map((id) => ({ id, label: t(`premium.tab.${id}`) }))} />
      {(tab === 'all' || tab === 'vip') && <VipPerks />}
      {shown.map((p) => (
        <Card key={p.id} className="mb-2 flex items-center gap-3">
          {p.category === 'vip' || p.category === 'founder' ? <Crown className="shrink-0 text-gold" /> : p.category === 'boost' ? <Rocket className="shrink-0 text-cyan" /> : <Gem className="shrink-0 text-accent" />}
          <div className="min-w-0 flex-1">
            <div className="font-semibold">{t(`premium.p.${p.id}`, { defaultValue: human(p.id) })}</div>
            <ProductLines c={p.contents} />
            {p.limits.perUser && <div className="mt-0.5 text-[11px] text-white/40">{t('premium.limit', { n: p.limits.perUser })}</div>}
          </div>
          {q.data.enabled ? (
            <Btn small tone="gold" disabled={busy} onClick={() => void buy(p.id)}>
              {t('premium.buyStars', { n: p.price_stars })}
            </Btn>
          ) : (
            <span className="num shrink-0 rounded-full bg-white/8 px-2.5 py-1 text-xs font-bold text-white/60">{p.price_stars} ⭐</span>
          )}
        </Card>
      ))}
      {(orders.data?.items.length ?? 0) > 0 && <h3 className="mb-2 mt-4 font-bold">{t('bank.history')}</h3>}
      {orders.data?.items.map((o) => (
        <Row key={o.id} label={`${t(`premium.p.${o.product_id}`, { defaultValue: human(o.product_id) })} · ${when(o.created_at)}`} value={t(`premium.status.${o.status}`, { defaultValue: o.status })} />
      ))}
    </>
  );
}

// ---------------- Settings ----------------

function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: ReactNode }) {
  return (
    <button onClick={() => onChange(!on)} className="flex w-full items-center justify-between py-2 text-sm">
      <span>{label}</span>
      <span className={`h-6 w-11 rounded-full p-0.5 transition ${on ? 'bg-accent' : 'bg-white/15'}`}>
        <span className={`block h-5 w-5 rounded-full bg-white transition ${on ? 'translate-x-5' : ''}`} />
      </span>
    </button>
  );
}

export function SettingsScreen() {
  const { t } = useTranslation();
  const me = useStore((s) => s.me);
  const save = useAction<{ settings: PlayerSettings }, Partial<PlayerSettings>>('PUT', '/me/settings', {});
  const s = me?.settings;
  if (!s) return <Spinner />;
  const set = (patch: Partial<PlayerSettings>) => save.mutate(patch);
  const notif = s.notifications ?? {};
  return (
    <>
      <Card className="mb-3">
        <div className="mb-2 text-xs uppercase text-white/50">{t('settings.language')}</div>
        <div className="flex flex-wrap gap-1.5">
          {LanguageSchema.options.map((l) => (
            <button
              key={l}
              onClick={() => {
                setLanguage(l);
                set({ language: l });
              }}
              className={`rounded-full px-3 py-1 text-sm ${s.language === l ? 'bg-accent' : 'bg-white/10'}`}
            >
              {l.toUpperCase()}
            </button>
          ))}
        </div>
      </Card>
      <Card className="mb-3">
        <div className="mb-2 text-xs uppercase text-white/50">{t('settings.privacy')}</div>
        <Tabs value={s.privacy ?? 'public'} onChange={(v) => set({ privacy: v })} options={(['public', 'friends', 'private'] as const).map((id) => ({ id, label: t(`settings.${id}`) }))} />
        <Toggle on={!!s.reducedMotion} onChange={(v) => set({ reducedMotion: v })} label={t('settings.reducedMotion')} />
      </Card>
      <GraphicsSettings />
      <Card className="mb-3">
        <div className="mb-1 text-xs uppercase text-white/50">{t('settings.notifications')}</div>
        {(['construction', 'trades', 'organizations', 'rewards', 'seasons', 'production'] as const).map((k) => (
          <Toggle key={k} on={notif[k] !== false} onChange={(v) => set({ notifications: { [k]: v } })} label={human(k)} />
        ))}
      </Card>
      <Card className="mb-3">
        <div className="mb-1 text-xs uppercase text-white/50">{t('chat.age16Section')}</div>
        <Toggle on={!!s.age16} onChange={(v) => set({ age16: v })} label={t('chat.age16')} />
        <p className="text-xs text-muted">{t('chat.age16Hint')}</p>
      </Card>
      <LogoutAll />
    </>
  );
}

/** Per-device graphics quality (localStorage) + optional performance overlay. Remounts the 3D world on change. */
function GraphicsSettings() {
  const { t } = useTranslation();
  const open = useStore((st) => st.open);
  const [pref, setP] = useState<QualityPref>(getPref());
  const [fps, setFps] = useState(perfOverlay());
  const [icons, setIcons] = useState(cityIcons());
  const apply = (p: QualityPref) => {
    setPref(p);
    setP(p);
    bus.dispatchEvent(new Event('gfx'));
  };
  return (
    <Card className="mb-3">
      <div className="mb-2 text-xs font-bold tracking-wide text-muted uppercase">{t('settings.graphics')}</div>
      <Tabs value={pref} onChange={apply} options={(['auto', 'low', 'medium', 'high'] as const).map((id) => ({ id, label: t(`settings.gfx.${id}`) }))} />
      <p className="mb-2 text-xs text-muted">{t(`settings.gfxHint.${pref}`)}</p>
      <Toggle
        on={fps}
        onChange={(v) => {
          setPerfOverlay(v);
          setFps(v);
          bus.dispatchEvent(new Event('gfx'));
        }}
        label={t('settings.showFps')}
      />
      <Toggle
        on={icons}
        onChange={(v) => {
          setCityIcons(v);
          setIcons(v);
          bus.dispatchEvent(new Event('markers'));
        }}
        label={t('markers.cityIcons')}
      />
      <p className="mb-2 text-xs text-muted">{t('markers.hint')}</p>
      <Btn small tone="ghost" className="mt-2 w-full" onClick={() => open({ kind: 'screen', screen: 'catalog' })}>
        {t('catalog.open')}
      </Btn>
    </Card>
  );
}

function LogoutAll() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const out = useAction('POST', '/auth/logout-all', { ok: '✓', refreshMe: false });
  return (
    <Btn tone="danger" small className="w-full" onClick={() => out.mutate({} as never, { onSuccess: () => (qc.clear(), location.reload()) })}>
      {t('settings.logoutAll')}
    </Btn>
  );
}

// ---------------- Report ----------------

export function ReportScreen({ param }: { param?: string | number }) {
  const { t } = useTranslation();
  const close = useStore((s) => s.close);
  const [type, id] = String(param ?? 'player:').split(':') as [string, string];
  const [reason, setReason] = useState('other');
  const [details, setDetails] = useState('');
  const send = useAction('POST', '/reports', { ok: t('report.sent'), refreshMe: false });
  return (
    <>
      <div className="mb-2 text-xs uppercase text-white/50">{t('report.reason')}</div>
      <div className="mb-3 flex flex-wrap gap-1.5">
        {['name', 'description', 'fraud', 'harassment', 'cheating', 'inappropriate', 'other'].map((r) => (
          <button key={r} onClick={() => setReason(r)} className={`rounded-full px-3 py-1 text-sm ${reason === r ? 'bg-coral' : 'bg-white/10'}`}>
            {human(r)}
          </button>
        ))}
      </div>
      <textarea value={details} maxLength={500} onChange={(e) => setDetails(e.target.value)} className="mb-3 h-24 w-full rounded-xl bg-white/10 p-3 text-sm outline-none" />
      <Btn tone="danger" className="w-full" disabled={send.isPending} onClick={() => send.mutate({ targetType: type, targetId: id, reason, details } as never, { onSuccess: close })}>
        {t('report.send')}
      </Btn>
    </>
  );
}

// ---------------- Help ----------------

export function HelpScreen() {
  const { t, i18n } = useTranslation();
  const ru = i18n.language === 'ru';
  const blocks: [string, string][] = ru
    ? [
        ['Мир', 'Nova City — стартовый город. Нажмите на здание или участок и затем на кнопку с его названием — вы мгновенно телепортируетесь туда.'],
        ['Работа', 'Выберите профессию в Центре занятости. Смена = мини-задача; оплата зависит от качества и уровня профессии и тратит энергию. Энергия восстанавливается со временем и от еды.'],
        ['Экономика', 'PC — внутриигровая валюта без вывода. Все переводы проходят через двойную запись в журнале. Рынок и биржа берут небольшую комиссию, которая выводится из оборота.'],
        ['Строительство', 'Купите участок и постройте здание. Проекты расширения финансируют игроки сообща — так открываются новые районы и города.'],
        ['Рейтинги', 'Очки только за полезные действия с дневными лимитами. Покупки не дают очков рейтинга и исключают из F2P-рейтинга на месяц. Итоги фиксируются 1-го числа (UTC).'],
        ['Правила', 'Запрещены мультиаккаунты, боты, эксплойты, оскорбления и мошенничество. Жалобы — через кнопку «Пожаловаться». Поддержка платежей: /paysupport в боте.'],
      ]
    : [
        ['World', 'Nova City is the starting city. Tap a building or plot, then the button with its name — you teleport there at once.'],
        ['Work', 'Pick a profession at the Job Center. A shift is a mini-task; pay depends on quality and profession level and costs energy. Energy regenerates over time and from food.'],
        ['Economy', 'PC is a soft currency with no cash-out. Every transfer goes through a double-entry ledger. Market and exchange fees are burned.'],
        ['Building', 'Buy a plot and build. Expansion projects are funded together by players — that is how new districts and cities appear.'],
        ['Rankings', 'Points come only from useful actions with daily caps. Purchases never give points and remove you from the F2P board for the month. Results are frozen on the 1st (UTC).'],
        ['Rules', 'No multi-accounts, bots, exploits, harassment or fraud. Use Report to flag abuse. Payment support: /paysupport in the bot.'],
      ];
  return (
    <>
      <Btn className="mb-3 w-full" tone="ghost" onClick={showTutorial}>
        <span className="flex items-center justify-center gap-1.5">
          <Sparkles size={16} /> {t('tutorial.again')}
        </span>
      </Btn>
      {blocks.map(([h, p]) => (
        <Card key={h} className="mb-2">
          <div className="mb-1 flex items-center gap-2 font-bold">
            <Flag size={14} className="text-accent" /> {h}
          </div>
          <p className="text-sm text-white/70">{p}</p>
        </Card>
      ))}
      <p className="mt-3 text-center text-xs text-white/40">{t('app.name')} · {t('app.slogan')}</p>
    </>
  );
}

