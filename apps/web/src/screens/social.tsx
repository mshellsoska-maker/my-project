import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Crown, Medal } from 'lucide-react';
import { CHUNK_SIZE, DEFAULT_CONFIG, ORG_ABOUT_MAX, ORG_HIRING_MAX, ORG_TAGLINE_MAX, OrgTypeSchema, PROFESSIONS, SEASON_TRACK, getItem, type Appearance, type OrgDTO, type ProjectDTO, type SeasonWindow, type TaskKind, type TradeDTO } from '@parallel/shared';
import { serverNow } from '../lib/api';
import { useAction, useApi } from '../lib/hooks';
import { nameOf } from '../lib/names';
import { bus, useStore } from '../lib/store';
import { deepLink, shareLink } from '../lib/telegram';
import { Avatar, Bar, Btn, Card, Empty, Input, ItemIcon, Num, Row, Spinner, Tabs, duration, fmt } from '../ui/kit';
import { TaskGame } from './work';

const human = (s: string) => s.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
const ID_RE = /^[A-Z0-9]{6,10}$/;
const cleanId = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);

// ---------------- Rankings ----------------

const CATS = ['global', 'f2p', 'supporters', 'business', 'builders', 'professions', 'organizations', 'cities'] as const;

interface Entry {
  rank: number;
  subjectType: string;
  publicId: string | null;
  name: string;
  points: number;
  appearance?: Appearance;
}

export function RankingsScreen() {
  const { t } = useTranslation();
  const open = useStore((s) => s.open);
  const [cat, setCat] = useState<(typeof CATS)[number] | 'hof'>('global');
  const q = useApi<{ period: { id: string; endsAt: number }; items: Entry[]; me: { rank: number | null; points: number } | null }>(cat === 'hof' ? null : `/rankings?category=${cat}`, { refetchInterval: 60_000 });
  const hof = useApi<{ monthly: { period_id: string; category: string; name: string; points: number }[]; championships: { id: number; title: string; name: string; score: number }[] }>(cat === 'hof' ? '/rankings/hall-of-fame' : null);
  return (
    <>
      <Tabs value={cat} onChange={setCat} options={[...CATS.map((c) => ({ id: c, label: t(`rankings.${c}`) })), { id: 'hof' as const, label: t('rankings.hallOfFame') }]} />
      {cat !== 'hof' && (
        <>
          <Card className="mb-3 flex items-center justify-between bg-gradient-to-r from-accent/30 to-transparent">
            <div>
              <div className="font-bold">{q.data?.me ? (q.data.me.rank ? t('rankings.yourPlace', { rank: q.data.me.rank }) : t('rankings.notRanked')) : q.data?.period.id}</div>
              {q.data?.me && (
                <div className="text-xs text-white/60">
                  {fmt(q.data.me.points)} {t('rankings.points')}
                </div>
              )}
            </div>
            {q.data && <div className="text-right text-xs text-white/60">{t('rankings.endsIn', { t: duration(q.data.period.endsAt - serverNow()) })}</div>}
          </Card>
          {!q.data ? <Spinner /> : q.data.items.length === 0 && <Empty />}
          {q.data?.items.map((e) => (
            <div key={`${e.rank}`} onClick={() => e.publicId && open({ kind: 'player', publicId: e.publicId })} className="flex items-center gap-3 border-b border-white/5 py-2">
              <span className={`w-8 text-center font-black ${e.rank === 1 ? 'text-gold' : e.rank <= 3 ? 'text-white' : 'text-white/50'}`}>{e.rank <= 3 ? ['🥇', '🥈', '🥉'][e.rank - 1] : e.rank}</span>
              {e.appearance ? <Avatar look={e.appearance} size={34} /> : <div className="h-8 w-5" />}
              <span className="flex-1 truncate font-semibold">{e.name}</span>
              <span className="text-sm text-gold">{fmt(e.points)}</span>
            </div>
          ))}
          <p className="mt-3 text-center text-xs text-white/40">{t('rankings.fairNote')}</p>
        </>
      )}
      {cat === 'hof' &&
        (!hof.data ? (
          <Spinner />
        ) : (
          <>
            {hof.data.monthly.length + hof.data.championships.length === 0 && <Empty />}
            {hof.data.monthly.map((h) => (
              <Row key={`${h.period_id}${h.category}`} label={`${h.period_id} · ${t(`rankings.${h.category}`)}`} value={<span className="flex items-center gap-1"><Crown size={14} className="text-gold" />{h.name}</span>} />
            ))}
            {hof.data.championships.map((h) => (
              <Row key={h.id} label={h.title} value={<span className="flex items-center gap-1"><Medal size={14} className="text-gold" />{h.name}</span>} />
            ))}
          </>
        ))}
    </>
  );
}

// ---------------- Season ----------------

interface RewardDTO {
  id: number;
  source: string;
  status: string;
  content: { pc?: number; items?: Record<string, number>; title?: string };
}

function rewardText(r: { pc?: number; items?: Record<string, number>; title?: string }) {
  return [r.pc ? `${fmt(r.pc)} PC` : '', ...Object.entries(r.items ?? {}).map(([id, n]) => `${nameOf(id)} ×${n}`), r.title ?? ''].filter(Boolean).join(' · ');
}

export function SeasonScreen() {
  const { t } = useTranslation();
  const q = useApi<{ season: SeasonWindow; progress: { points: number; claimed_tiers: number }; top: { name: string; points: number }[] }>('/seasons/current');
  const rewards = useApi<{ items: RewardDTO[] }>('/rewards');
  const claim = useAction('POST', '/seasons/claim', { invalidate: [['/seasons/current'], ['/inventory']], ok: '🎁' });
  const claimReward = useAction<unknown, { id: number }>('POST', (v) => `/rewards/${v.id}/claim`, { invalidate: [['/rewards'], ['/inventory']], ok: '🎁' });
  const d = q.data;
  if (!d) return <Spinner />;
  const pts = d.progress.points;
  const pending = (rewards.data?.items ?? []).filter((r) => r.status === 'pending');
  return (
    <>
      <Card className="mb-3 bg-gradient-to-br from-gold/30 via-accent/20 to-transparent">
        <div className="text-xs uppercase text-white/60">{d.season.id}</div>
        <div className="text-xl font-black" style={{ color: d.season.theme.color }}>
          {human(d.season.theme.slug.replace(/-/g, ' '))}
        </div>
        <div className="text-xs text-white/60">{t('season.endsIn', { t: duration(d.season.endsAt - serverNow()) })}</div>
        <div className="mt-2 flex items-center justify-between text-sm">
          <span>{t('season.points')}</span>
          <b className="text-gold">{fmt(pts)}</b>
        </div>
      </Card>
      {pending.map((r) => (
        <Card key={r.id} className="mb-2 flex items-center justify-between border border-gold/40">
          <span className="text-sm">
            🎁 {human(r.source)}: {rewardText(r.content)}
          </span>
          <Btn small tone="gold" onClick={() => claimReward.mutate({ id: r.id })}>
            {t('season.claim')}
          </Btn>
        </Card>
      ))}
      {SEASON_TRACK.map((tier, i) => {
        const claimed = i < d.progress.claimed_tiers;
        const next = i === d.progress.claimed_tiers;
        return (
          <div key={i} className="flex items-center gap-3 py-1.5">
            <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold ${claimed ? 'bg-mint text-ink' : pts >= tier.points ? 'bg-gold text-ink' : 'bg-white/10'}`}>{i + 1}</div>
            <div className="flex-1">
              <div className="text-sm font-semibold">{rewardText(tier.reward)}</div>
              <Bar value={pts} max={tier.points} color={claimed ? '#34d399' : '#fbbf24'} />
            </div>
            {claimed ? (
              <span className="text-xs text-mint">{t('season.claimed')}</span>
            ) : (
              <Btn small tone="gold" disabled={!next || pts < tier.points || claim.isPending} onClick={() => claim.mutate({} as never)}>
                {t('season.claim')}
              </Btn>
            )}
          </div>
        );
      })}
      {d.top.length > 0 && <h3 className="mb-1 mt-4 font-bold">Top</h3>}
      {d.top.slice(0, 10).map((p, i) => <Row key={i} label={`${i + 1}. ${p.name}`} value={fmt(p.points)} />)}
    </>
  );
}

// ---------------- Championships ----------------

interface Champ {
  id: number;
  title: string;
  kind: TaskKind;
  status: string;
  starts_at: number;
  ends_at: number;
  participants: number;
  rules: { attemptsPerDay?: number; rewards?: unknown };
}

function ChampPlay({ id }: { id: number }) {
  const { t } = useTranslation();
  const task = useApi<{ task: { kind: TaskKind; payload: unknown } | null; attempt: number; attemptsLeft: number }>(`/championships/${id}/task`);
  const submit = useAction<{ score: number }, { attempt: number; answer: number[] }>('POST', `/championships/${id}/submit`, { invalidate: [[`/championships/${id}/task`], [`/championships/${id}`]], ok: (r) => `${t('common.done')}: ${r.score}` });
  const [key, setKey] = useState(0);
  const onAnswer = useCallback(
    (answer: number[]) => {
      if (!task.data?.task) return;
      submit.mutate({ attempt: task.data.attempt, answer }, { onSettled: () => setKey((k) => k + 1) });
    },
    [task.data, submit],
  );
  if (!task.data) return <Spinner />;
  if (!task.data.task) return <Empty>0 / {t('common.done')}</Empty>;
  return (
    <Card className="mb-3">
      <div className="mb-2 text-xs text-white/60">
        {t(`work.task${task.data.task.kind[0]!.toUpperCase()}${task.data.task.kind.slice(1)}`)} · {task.data.attemptsLeft}
      </div>
      <TaskGame key={`${task.data.attempt}:${key}`} kind={task.data.task.kind} payload={task.data.task.payload} onAnswer={onAnswer} />
    </Card>
  );
}

export function ChampionshipsScreen({ param }: { param?: string | number }) {
  const { t } = useTranslation();
  const [sel, setSel] = useState<number | null>(param ? Number(param) : null);
  const list = useApi<{ items: Champ[] }>('/championships');
  const detail = useApi<{ championship: Champ; board: { rank?: number; name: string; score: number }[]; mine: { score: number; attempts: number } | null }>(sel ? `/championships/${sel}` : null, { refetchInterval: 30_000 });
  if (sel) {
    const d = detail.data;
    if (!d) return <Spinner />;
    const c = d.championship;
    return (
      <>
        <button className="mb-2 text-sm text-accent" onClick={() => setSel(null)}>
          ← {t('common.back')}
        </button>
        <Card className="mb-3 bg-gradient-to-br from-gold/25 to-transparent">
          <div className="text-lg font-black">{c.title}</div>
          <div className="text-xs text-white/60">
            {human(c.kind)} · {c.status} · {c.status === 'active' ? duration(c.ends_at - serverNow()) : new Date(c.ends_at).toLocaleDateString()}
          </div>
          {d.mine && <Row label="Best" value={d.mine.score} />}
        </Card>
        {c.status === 'active' && <ChampPlay id={c.id} />}
        {d.board.map((r, i) => <Row key={i} label={`${r.rank ?? i + 1}. ${r.name}`} value={r.score} />)}
        {d.board.length === 0 && <Empty />}
      </>
    );
  }
  if (!list.data) return <Spinner />;
  if (!list.data.items.length) return <Empty />;
  return (
    <>
      <p className="mb-3 text-xs text-white/50">{t('rankings.fairNote')}</p>
      {list.data.items.map((c) => (
        <Card key={c.id} className="mb-2" onClick={() => setSel(c.id)}>
          <div className="flex justify-between">
            <span className="font-semibold">{c.title}</span>
            <span className={`text-xs ${c.status === 'active' ? 'text-mint' : 'text-white/50'}`}>{c.status}</span>
          </div>
          <div className="text-xs text-white/50">
            {human(c.kind)} · 👥 {c.participants}
          </div>
        </Card>
      ))}
    </>
  );
}

// ---------------- Friends ----------------

interface Friend {
  status: string;
  public_id: string;
  name: string;
  level: number;
  online: boolean;
  appearance: Appearance | null;
}

export function FriendsScreen() {
  const { t } = useTranslation();
  const open = useStore((s) => s.open);
  const me = useStore((s) => s.me);
  const q = useApi<{ items: Friend[] }>('/friends', { refetchInterval: 30_000 });
  const [id, setId] = useState('');
  const req = useAction('POST', '/friends/request', { invalidate: [['/friends']], ok: '✓' });
  const act = useAction<unknown, { id: string; action: string }>('POST', (v) => `/friends/${v.id}/${v.action}`, { invalidate: [['/friends']] });
  const items = q.data?.items ?? [];
  const incoming = items.filter((f) => f.status === 'pending_in');
  const accepted = items.filter((f) => f.status === 'accepted');
  const outgoing = items.filter((f) => f.status === 'pending_out');
  return (
    <>
      <Card className="mb-3">
        <div className="mb-2 text-sm font-semibold">{t('friends.byId')}</div>
        <div className="flex gap-2">
          <Input value={id} onChange={(e) => setId(cleanId(e.target.value))} placeholder="ABC123" />
          <Btn small disabled={!ID_RE.test(id) || req.isPending} onClick={() => req.mutate({ player: id } as never, { onSuccess: () => setId('') })}>
            {t('friends.add')}
          </Btn>
        </div>
        {me?.profile && (
          <button className="mt-2 text-xs text-accent" onClick={() => shareLink(me.profile!.name, deepLink(`player_${me.profile!.publicId}`))}>
            {t('common.share')} · ID {me.profile.publicId}
          </button>
        )}
      </Card>
      {!q.data && <Spinner />}
      {incoming.length > 0 && <h3 className="mb-2 font-bold">{t('friends.requests')}</h3>}
      {incoming.map((f) => (
        <Card key={f.public_id} className="mb-2 flex items-center gap-2">
          <span className="flex-1 font-semibold">{f.name}</span>
          <Btn small tone="mint" onClick={() => act.mutate({ id: f.public_id, action: 'accept' })}>
            {t('friends.accept')}
          </Btn>
          <Btn small tone="ghost" onClick={() => act.mutate({ id: f.public_id, action: 'decline' })}>
            {t('friends.decline')}
          </Btn>
        </Card>
      ))}
      {accepted.map((f) => (
        <Card key={f.public_id} className="mb-2 flex items-center gap-3" onClick={() => open({ kind: 'player', publicId: f.public_id })}>
          {f.appearance ? <Avatar look={f.appearance} size={40} /> : null}
          <div className="flex-1">
            <div className="font-semibold">{f.name}</div>
            <div className="text-xs text-white/50">
              {t('common.lv', { n: f.level })} · <span className={f.online ? 'text-mint' : ''}>{f.online ? t('friends.online') : t('friends.offline')}</span>
            </div>
          </div>
        </Card>
      ))}
      {outgoing.map((f) => (
        <Row key={f.public_id} label={f.name} value={<span className="text-xs text-white/40">…</span>} />
      ))}
      {q.data && items.length === 0 && <Empty />}
    </>
  );
}

// ---------------- Trades ----------------

function TradeSideView({ side, title }: { side: TradeDTO['from']; title: string }) {
  return (
    <div className="flex-1 rounded-xl bg-white/5 p-2">
      <div className="mb-1 text-[11px] uppercase text-white/50">
        {title} {side.confirmed && '✓'}
      </div>
      {side.pc > 0 && <div className="text-sm text-gold">{fmt(side.pc)} PC</div>}
      {side.items.map((i) => (
        <div key={i.itemId} className="flex items-center gap-1.5 text-sm">
          <ItemIcon id={i.itemId} size={20} /> {nameOf(i.itemId)} ×{i.qty}
        </div>
      ))}
      {side.pc === 0 && side.items.length === 0 && <div className="text-sm text-white/30">—</div>}
    </div>
  );
}

function OfferEditor({ onSubmit, busy, label }: { onSubmit: (v: { items: { itemId: string; qty: number }[]; pc: number }) => void; busy: boolean; label: string }) {
  const inv = useApi<{ items: { itemId: string; qty: number }[] }>('/inventory');
  const [sel, setSel] = useState<Record<string, number>>({});
  const [pc, setPc] = useState(0);
  const tradable = (inv.data?.items ?? []).filter((i) => getItem(i.itemId)?.tradable && i.qty > 0);
  return (
    <Card className="mb-3">
      <div className="mb-2 grid grid-cols-6 gap-1.5">
        {tradable.map((i) => (
          <button key={i.itemId} onClick={() => setSel({ ...sel, [i.itemId]: sel[i.itemId] ? 0 : 1 })} className={`relative rounded-lg p-1 ${sel[i.itemId] ? 'bg-accent/50' : 'bg-white/5'}`}>
            <ItemIcon id={i.itemId} size={34} />
            <span className="absolute bottom-0 right-0.5 text-[9px]">{i.qty}</span>
          </button>
        ))}
      </div>
      {Object.entries(sel)
        .filter(([, n]) => n > 0)
        .map(([id, n]) => (
          <Row key={id} label={nameOf(id)} value={<Num value={n} onChange={(v) => setSel({ ...sel, [id]: v })} max={tradable.find((x) => x.itemId === id)?.qty ?? 1} />} />
        ))}
      <Row label="PC" value={<Num value={pc} min={0} onChange={setPc} max={10_000_000} />} />
      <Btn
        small
        className="mt-2 w-full"
        disabled={busy}
        onClick={() =>
          onSubmit({
            items: Object.entries(sel)
              .filter(([, n]) => n > 0)
              .map(([itemId, qty]) => ({ itemId, qty })),
            pc,
          })
        }
      >
        {label}
      </Btn>
    </Card>
  );
}

export function TradesScreen({ param }: { param?: string | number }) {
  const { t } = useTranslation();
  const [to, setTo] = useState(typeof param === 'string' ? param : '');
  const q = useApi<{ items: TradeDTO[] }>('/trades', { refetchInterval: 10_000 });
  const create = useAction('POST', '/trades', { invalidate: [['/trades']], ok: '✓' });
  const update = useAction<unknown, { id: number; items: { itemId: string; qty: number }[]; pc: number }>('PUT', (v) => `/trades/${v.id}`, { invalidate: [['/trades']], ok: '✓' });
  const confirm = useAction<unknown, { id: number; revision: number }>('POST', (v) => `/trades/${v.id}/confirm`, { invalidate: [['/trades'], ['/inventory']], ok: t('trade.confirmed') });
  const cancel = useAction<unknown, { id: number }>('POST', (v) => `/trades/${v.id}/cancel`, { invalidate: [['/trades']] });
  const [editing, setEditing] = useState<number | null>(null);
  return (
    <>
      <div className="mb-2 flex gap-2">
        <Input value={to} onChange={(e) => setTo(cleanId(e.target.value))} placeholder={t('bank.to')} />
      </div>
      {ID_RE.test(to) && <OfferEditor busy={create.isPending} label={t('trade.offer')} onSubmit={(v) => create.mutate({ toPlayer: to, ...v } as never, { onSuccess: () => setTo('') })} />}
      {!q.data ? <Spinner /> : q.data.items.length === 0 && <Empty />}
      {q.data?.items.map((tr) => {
        const mine = tr.mine === 'from' ? tr.from : tr.to;
        const theirs = tr.mine === 'from' ? tr.to : tr.from;
        const open = tr.status === 'open';
        return (
          <Card key={tr.id} className="mb-3">
            <div className="mb-2 flex justify-between text-sm">
              <b>{theirs.name}</b>
              <span className="text-xs text-white/50">
                #{tr.id} · r{tr.revision} · {tr.status}
              </span>
            </div>
            <div className="flex gap-2">
              <TradeSideView side={mine} title={t('trade.yourSide')} />
              <TradeSideView side={theirs} title={t('trade.theirSide')} />
            </div>
            {open && editing === tr.id && <div className="mt-2"><OfferEditor busy={update.isPending} label={t('common.save')} onSubmit={(v) => update.mutate({ id: tr.id, ...v }, { onSuccess: () => setEditing(null) })} /></div>}
            {open && (
              <div className="mt-2 flex gap-2">
                <Btn small tone="mint" className="flex-1" disabled={mine.confirmed || confirm.isPending} onClick={() => confirm.mutate({ id: tr.id, revision: tr.revision })}>
                  {mine.confirmed ? t('trade.waiting') : t('trade.confirm')}
                </Btn>
                <Btn small tone="ghost" onClick={() => setEditing(editing === tr.id ? null : tr.id)}>
                  ✎
                </Btn>
                <Btn small tone="danger" onClick={() => cancel.mutate({ id: tr.id })}>
                  ✕
                </Btn>
              </div>
            )}
          </Card>
        );
      })}
    </>
  );
}

// ---------------- Organizations ----------------

interface OrgDetail {
  org: OrgDTO;
  members: { public_id: string; name: string; level: number; role: string; role_id: number; rank: number }[];
  roles: { id: number; name: string; rank: number; permissions: string[] }[];
  buildings: { id: number; type: string; name: string | null; level: number }[];
  private: null | {
    balance: number;
    inventory: { item_id: string; qty: number }[];
    log: { action: string; actor: string | null; created_at: number }[];
    applications: { id: number; public_id: string; name: string; level: number }[];
    me: { role: string; rank: number; permissions: string[]; isOwner: boolean };
  };
}

/** Where the organization lives: show it on the map, go inside; organizations from before HQs can get one. */
function HqCard({ org, canManage }: { org: OrgDTO; canManage: boolean }) {
  const { t } = useTranslation();
  const open = useStore((s) => s.open);
  const setTab = useStore((s) => s.setTab);
  const build = useAction('POST', `/orgs/${org.id}/hq`, { invalidate: [[`/orgs/${org.id}`]], ok: '✓' });
  if (!org.hq) {
    if (!canManage) return null;
    return (
      <Card className="mb-3">
        <div className="mb-1 text-sm font-bold">🏢 {t('org.hq')}</div>
        <p className="mb-2 text-[12px] text-white/60">{t('org.hqMissing')}</p>
        <Btn small className="w-full" onClick={() => build.mutate({ kind: 'new' } as never)}>
          {t('org.hqBuild')}
        </Btn>
      </Card>
    );
  }
  const hq = org.hq;
  return (
    <Card className="mb-3 flex items-center gap-2">
      <span className="text-xl">🏢</span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-bold">{t('org.hq')}</div>
        <div className="truncate text-[11.5px] text-muted">
          {hq.type === 'org_hq' ? '' : `${nameOf(hq.type)} · `}
          {hq.x}, {hq.y}
        </div>
      </div>
      <Btn
        small
        tone="ghost"
        onClick={() => {
          setTab('world');
          bus.dispatchEvent(new CustomEvent('focus', { detail: { x: hq.x + 1, y: hq.y + 1 } }));
        }}
      >
        {t('org.hqShow')}
      </Btn>
      <Btn small onClick={() => open({ kind: 'interior', id: hq.buildingId })}>
        {t('org.hqEnter')}
      </Btn>
    </Card>
  );
}

function OrgView({ id }: { id: number }) {
  const { t } = useTranslation();
  const open = useStore((s) => s.open);
  const me = useStore((s) => s.me);
  const path = `/orgs/${id}`;
  const q = useApi<OrgDetail>(path);
  const [amount, setAmount] = useState(100);
  const [invite, setInvite] = useState('');
  const [payTo, setPayTo] = useState('');
  const inv = [[path], ['/orgs/mine']];
  const deposit = useAction('POST', `${path}/deposit`, { invalidate: inv, idempotent: true, ok: '✓' });
  const withdraw = useAction('POST', `${path}/withdraw`, { invalidate: inv, idempotent: true, ok: '✓' });
  const sendInvite = useAction('POST', `${path}/invites`, { invalidate: inv, ok: '✓' });
  const leave = useAction('POST', `${path}/leave`, { invalidate: inv });
  const apply = useAction('POST', `${path}/apply`, { invalidate: inv, ok: '✓' });
  const decide = useAction<unknown, { inviteId: number; action: string }>('POST', (v) => `/orgs/invites/${v.inviteId}/${v.action}`, { invalidate: inv });
  const d = q.data;
  if (!d) return <Spinner />;
  const priv = d.private;
  const can = (p: string) => !!priv && (priv.me.isOwner || priv.me.permissions.includes(p));
  return (
    <>
      <Card className="mb-3 bg-gradient-to-br from-primary/25 to-transparent">
        <div className="font-display text-lg font-bold">{d.org.name}</div>
        <div className="text-xs text-muted">
          {human(d.org.type)} · {t('common.owner')}: {d.org.ownerName} · 👥 {d.org.members}
        </div>
        <OrgAbout org={d.org} full />
      </Card>
      <HqCard org={d.org} canManage={can('manage_assets')} />
      {!priv && !me?.profile?.orgId && (
        <Btn className="mb-3 w-full" disabled={!d.org.recruiting} onClick={() => apply.mutate({} as never)}>
          {d.org.recruiting ? t('org.wantJoin') : t('org.closedBadge')}
        </Btn>
      )}
      {priv && can('manage_org') && <OrgProfileEditor org={d.org} />}
      {priv && (
        <>
          <Card className="mb-3">
            <Row label={t('org.treasury')} value={`${fmt(priv.balance)} PC`} />
            <Row label="PC" value={<Num value={amount} onChange={setAmount} max={10_000_000} />} />
            <div className="mt-2 grid grid-cols-2 gap-2">
              <Btn small tone="mint" onClick={() => deposit.mutate({ amount } as never)}>
                {t('org.deposit')}
              </Btn>
              {can('manage_treasury') && (
                <div className="flex gap-1">
                  <Input value={payTo} onChange={(e) => setPayTo(cleanId(e.target.value))} placeholder="ID" />
                  <Btn small tone="gold" disabled={!ID_RE.test(payTo)} onClick={() => withdraw.mutate({ amount, to: payTo } as never)}>
                    {t('org.payout')}
                  </Btn>
                </div>
              )}
            </div>
          </Card>
          {can('manage_members') && (
            <Card className="mb-3">
              <div className="flex gap-2">
                <Input value={invite} onChange={(e) => setInvite(cleanId(e.target.value))} placeholder={t('org.invite')} />
                <Btn small disabled={!ID_RE.test(invite)} onClick={() => sendInvite.mutate({ player: invite } as never, { onSuccess: () => setInvite('') })}>
                  +
                </Btn>
              </div>
              {priv.applications.map((a) => (
                <div key={a.id} className="mt-2 flex items-center gap-2 text-sm">
                  <span className="flex-1">
                    {a.name} · {t('common.lv', { n: a.level })}
                  </span>
                  <Btn small tone="mint" onClick={() => decide.mutate({ inviteId: a.id, action: 'accept' })}>
                    ✓
                  </Btn>
                  <Btn small tone="ghost" onClick={() => decide.mutate({ inviteId: a.id, action: 'decline' })}>
                    ✕
                  </Btn>
                </div>
              ))}
            </Card>
          )}
        </>
      )}
      <h3 className="mb-1 font-bold">{t('org.members')}</h3>
      {d.members.map((m) => (
        <div key={m.public_id} className="flex justify-between border-b border-white/5 py-1.5 text-sm" onClick={() => open({ kind: 'player', publicId: m.public_id })}>
          <span>{m.name}</span>
          <span className="text-white/50">{m.role}</span>
        </div>
      ))}
      {d.buildings.length > 0 && <h3 className="mb-1 mt-3 font-bold">{t('more.properties')}</h3>}
      {d.buildings.map((b) => (
        <Row key={b.id} label={b.name || nameOf(b.type)} value={t('common.lv', { n: b.level })} />
      ))}
      {priv && (
        <>
          <h3 className="mb-1 mt-3 font-bold">{t('org.log')}</h3>
          {priv.log.slice(0, 15).map((l, i) => (
            <div key={i} className="text-xs text-white/50">
              {new Date(l.created_at).toLocaleString()} · {l.actor ?? '—'} · {human(l.action)}
            </div>
          ))}
          {!priv.me.isOwner && (
            <Btn tone="danger" small className="mt-4 w-full" onClick={() => leave.mutate({} as never)}>
              {t('org.leave')}
            </Btn>
          )}
        </>
      )}
    </>
  );
}

/** Public pitch: tagline, hiring status and wanted professions; `full` adds the "about us" text. */
export function OrgAbout({ org, full }: { org: Pick<OrgDTO, 'tagline' | 'description' | 'recruiting' | 'hiring' | 'aboutHidden'>; full?: boolean }) {
  const { t } = useTranslation();
  return (
    <>
      {org.tagline && <div className="mt-1.5 text-[13.5px] font-semibold text-cyan">{org.tagline}</div>}
      {full && (org.description ? <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-text/85">{org.description}</p> : !org.tagline && <p className="mt-1.5 text-xs text-muted">{t('org.noAbout')}</p>)}
      {org.recruiting && org.hiring.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-1">
          <span className="text-[11px] text-muted">{t('org.hiring')}:</span>
          {org.hiring.map((h) => (
            <span key={h} className="rounded-full bg-primary/18 px-2 py-0.5 text-[11px] font-semibold text-[#c7c8ff]">
              {nameOf(h)}
            </span>
          ))}
        </div>
      )}
      {full && !org.recruiting && <div className="mt-2 text-[11px] font-semibold text-muted">{t('org.closedBadge')}</div>}
    </>
  );
}

/** Owner's editor for the public profile ("визитка"), with live counters and the publishing rules. */
function OrgProfileEditor({ org }: { org: OrgDTO }) {
  const { t } = useTranslation();
  const [tagline, setTagline] = useState(org.tagline);
  const [about, setAbout] = useState(org.description);
  const [recruiting, setRecruiting] = useState(org.recruiting);
  const [hiring, setHiring] = useState<string[]>(org.hiring);
  const save = useAction('PUT', `/orgs/${org.id}`, { invalidate: [[`/orgs/${org.id}`], ['/orgs']], ok: t('org.saved') });
  const toggle = (id: string) => setHiring((h) => (h.includes(id) ? h.filter((x) => x !== id) : h.length < ORG_HIRING_MAX ? [...h, id] : h));
  const dirty = tagline !== org.tagline || about !== org.description || recruiting !== org.recruiting || hiring.join() !== org.hiring.join();
  return (
    <Card className="mb-3">
      <div className="font-display font-bold">{t('org.profile')}</div>
      <div className="mb-2 text-xs text-muted">{t('org.profileHint')}</div>
      {org.aboutHidden && <div className="mb-2 rounded-[10px] bg-danger/15 px-2.5 py-1.5 text-xs text-danger">{t('org.hidden')}</div>}
      <label className="mb-1 flex justify-between text-xs text-muted">
        <span>{t('org.tagline')}</span>
        <span className="num">
          {tagline.length}/{ORG_TAGLINE_MAX}
        </span>
      </label>
      <Input value={tagline} maxLength={ORG_TAGLINE_MAX} onChange={(e) => setTagline(e.target.value)} placeholder={t('org.taglinePh')} />
      <label className="mb-1 mt-2.5 flex justify-between text-xs text-muted">
        <span>{t('org.about')}</span>
        <span className="num">
          {about.length}/{ORG_ABOUT_MAX}
        </span>
      </label>
      <textarea
        value={about}
        maxLength={ORG_ABOUT_MAX}
        rows={6}
        onChange={(e) => setAbout(e.target.value)}
        placeholder={t('org.aboutPh')}
        className="w-full resize-none rounded-[12px] border border-white/8 bg-bg/60 px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/40"
      />
      <label className="mt-2 flex items-center gap-2 text-sm">
        <input type="checkbox" checked={recruiting} onChange={(e) => setRecruiting(e.target.checked)} className="h-4 w-4 accent-[#6366f1]" />
        {t('org.recruiting')}
      </label>
      {recruiting && (
        <>
          <div className="mb-1 mt-2 text-xs text-muted">
            {t('org.hiring')} · {t('org.hiringHint')}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {PROFESSIONS.map((p) => (
              <button key={p.id} onClick={() => toggle(p.id)} className={`rounded-full px-2.5 py-1 text-xs ${hiring.includes(p.id) ? 'bg-primary text-white' : 'bg-white/8 text-muted'}`}>
                {nameOf(p.id)}
              </button>
            ))}
          </div>
        </>
      )}
      <div className="mt-2.5 text-[11px] text-muted">{t('org.rules')}</div>
      <Btn small className="mt-2 w-full" disabled={!dirty || save.isPending} onClick={() => save.mutate({ tagline, description: about, recruiting, hiring } as never)}>
        {t('org.save')}
      </Btn>
    </Card>
  );
}

interface HqOptions {
  fee: number;
  newPlot: { id: number; x: number; y: number; price: number } | null;
  buildings: { id: number; type: string; name: string | null; x: number; y: number }[];
}

/**
 * Founding an organization: every organization lives in a building — a new headquarters the city puts up on the
 * nearest free plot, or a building the founder already owns (bought business, office they built).
 */
function FoundOrg({ preset }: { preset: number | null }) {
  const { t } = useTranslation();
  const me = useStore((s) => s.me);
  const opts = useApi<HqOptions>('/orgs/hq-options');
  const [name, setName] = useState('');
  const [type, setType] = useState<string>('company');
  const [hq, setHq] = useState<number | 'new' | null>(preset);
  const create = useAction('POST', '/orgs', { invalidate: [['/orgs/mine'], ['/orgs'], ['/orgs/hq-options']], idempotent: true, ok: '✓' });
  const o = opts.data;
  const founder = (me?.profile?.founderCredits ?? 0) > 0;
  const pick = hq ?? (o?.buildings[0]?.id ?? (o?.newPlot ? 'new' : null));
  const cost = !o || founder ? 0 : o.fee + (pick === 'new' ? (o.newPlot?.price ?? 0) : 0);
  const choice = (key: number | 'new', title: string, sub: string) => (
    <button key={key} onClick={() => setHq(key)} className={`flex w-full items-center gap-2 rounded-[12px] border px-3 py-2 text-left ${pick === key ? 'border-cyan bg-cyan/10' : 'border-white/10 bg-white/[0.04]'}`}>
      <span className={`h-3.5 w-3.5 shrink-0 rounded-full border-2 ${pick === key ? 'border-cyan bg-cyan' : 'border-white/30'}`} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-bold">{title}</span>
        <span className="block truncate text-[11.5px] text-muted">{sub}</span>
      </span>
    </button>
  );
  return (
    <Card className="mb-3">
      <div className="mb-2 font-semibold">{t('org.create')}</div>
      <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={20} placeholder={t('create.name')} />
      <div className="scroll my-2 flex gap-1.5 overflow-x-auto">
        {OrgTypeSchema.options.map((x) => (
          <button key={x} onClick={() => setType(x)} className={`shrink-0 rounded-full px-2.5 py-1 text-xs ${type === x ? 'bg-accent' : 'bg-white/10'}`}>
            {human(x)}
          </button>
        ))}
      </div>
      <div className="mb-1 text-[11px] font-bold tracking-wider text-muted uppercase">{t('org.hq')}</div>
      <p className="mb-2 text-[12px] leading-snug text-white/55">{t('org.hqHint')}</p>
      {!o ? (
        <Spinner />
      ) : (
        <div className="mb-2 flex flex-col gap-1.5">
          {o.buildings.map((b) => choice(b.id, b.name ?? nameOf(b.type), t('org.hqMine', { x: b.x, y: b.y })))}
          {o.newPlot && choice('new', t('org.hqNew'), t('org.hqNewSub', { x: o.newPlot.x, y: o.newPlot.y, n: fmt(o.newPlot.price) }))}
          {!o.newPlot && o.buildings.length === 0 && <p className="text-[12px] text-white/60">{t('org.hqNone')}</p>}
        </div>
      )}
      <Btn
        small
        className="w-full"
        disabled={name.trim().length < 3 || create.isPending || pick === null}
        onClick={() => create.mutate({ name: name.trim(), type, description: '', logo: { shape: 0, color: 0, symbol: 0 }, hq: pick === 'new' ? { kind: 'new', plotId: o?.newPlot?.id } : { kind: 'building', buildingId: pick } } as never)}
      >
        {t('org.create')} · {founder ? t('org.founderFree') : `${fmt(cost)} PC`}
      </Btn>
    </Card>
  );
}

export function OrgScreen({ param }: { param?: string | number }) {
  const { t } = useTranslation();
  const mine = useApi<{ membership: { orgId: number } | null; invites: { id: number; org_id: number; name: string }[] }>('/orgs/mine');
  const me = useStore((s) => s.me);
  const myProf = me?.profile?.profession ?? null;
  const [filter, setFilter] = useState<'all' | 'recruiting' | 'mine'>('all');
  const list = useApi<{ items: OrgDTO[] }>(filter === 'all' ? '/orgs' : filter === 'recruiting' ? '/orgs?recruiting=1' : `/orgs?hiring=${myProf}`);
  const [view, setView] = useState<number | null>(param && !String(param).startsWith('hq:') ? Number(param) : null);
  const decide = useAction<unknown, { inviteId: number; action: string }>('POST', (v) => `/orgs/invites/${v.inviteId}/${v.action}`, { invalidate: [['/orgs/mine']] });
  if (!mine.data) return <Spinner />;
  const target = view ?? mine.data.membership?.orgId ?? null;
  if (target)
    return (
      <>
        {view && view !== mine.data.membership?.orgId && (
          <button className="mb-2 text-sm text-accent" onClick={() => setView(null)}>
            ← {t('common.back')}
          </button>
        )}
        <OrgView id={target} />
      </>
    );
  return (
    <>
      <Card className="mb-3 text-sm text-white/70">{t('org.none')}</Card>
      {mine.data.invites.map((i) => (
        <Card key={i.id} className="mb-2 flex items-center gap-2">
          <span className="flex-1 text-sm">✉ {i.name}</span>
          <Btn small tone="mint" onClick={() => decide.mutate({ inviteId: i.id, action: 'accept' })}>
            ✓
          </Btn>
          <Btn small tone="ghost" onClick={() => decide.mutate({ inviteId: i.id, action: 'decline' })}>
            ✕
          </Btn>
        </Card>
      ))}
      <FoundOrg preset={typeof param === 'string' && param.startsWith('hq:') ? Number(param.slice(3)) : null} />
      <div className="mb-2 flex gap-1.5">
        {(myProf ? (['all', 'recruiting', 'mine'] as const) : (['all', 'recruiting'] as const)).map((f) => (
          <button key={f} onClick={() => setFilter(f)} className={`rounded-full px-3 py-1 text-xs font-semibold ${filter === f ? 'bg-primary text-white' : 'bg-white/8 text-muted'}`}>
            {f === 'all' ? t('org.all') : f === 'recruiting' ? t('org.recruitingBadge') : t('org.forMyProfession')}
          </button>
        ))}
      </div>
      {list.data?.items.map((o) => (
        <Card key={o.id} className="mb-2" onClick={() => setView(o.id)}>
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1 truncate font-semibold">{o.name}</div>
            {o.recruiting && <span className="rounded-full bg-success/15 px-2 py-0.5 text-[10.5px] font-bold text-success">{t('org.recruitingBadge')}</span>}
          </div>
          <div className="text-xs text-muted">
            {human(o.type)} · 👥 {o.members} · ★ {o.reputation}
          </div>
          <OrgAbout org={o} />
        </Card>
      ))}
    </>
  );
}

// ---------------- Cities ----------------

interface CityDTO {
  id: number;
  name: string;
  founderName: string | null;
  mayorName: string | null;
  taxBp: number;
  population: number;
  chunks: number;
  description: string;
  isSystem: boolean;
}

function CityView({ id }: { id: number }) {
  const { t } = useTranslation();
  const path = `/cities/${id}`;
  const q = useApi<{ city: CityDTO & { treasury: number }; history: { kind: string; created_at: number }[]; organizations: { id: number; name: string }[]; myRole: string | null }>(path);
  const join = useAction('POST', `${path}/join`, { invalidate: [[path]], ok: '✓' });
  const [tax, setTax] = useState<number | null>(null);
  const setTaxA = useAction('PUT', `${path}/tax`, { invalidate: [[path]], ok: '✓' });
  const d = q.data;
  if (!d) return <Spinner />;
  const c = d.city;
  return (
    <>
      <Card className="mb-3 bg-gradient-to-br from-gold/25 to-transparent">
        <div className="text-xl font-black">{c.name}</div>
        {c.description && <p className="text-sm text-white/70">{c.description}</p>}
        <Row label={t('city.mayor')} value={c.mayorName ?? '—'} />
        <Row label={t('city.founder')} value={c.founderName ?? 'PARALLEL'} />
        <Row label={t('city.citizens')} value={fmt(c.population)} />
        <Row label={t('city.tax')} value={`${c.taxBp / 100}%`} />
        <Row label={t('city.treasury')} value={`${fmt(c.treasury)} PC`} />
      </Card>
      {!d.myRole && (
        <Btn className="mb-3 w-full" onClick={() => join.mutate({} as never)}>
          {t('city.join')}
        </Btn>
      )}
      {d.myRole === 'mayor' && (
        <Card className="mb-3">
          <Row label={`${t('city.tax')} (‰ ×10)`} value={<Num value={tax ?? c.taxBp} min={0} max={1000} onChange={setTax} />} />
          <Btn small className="w-full" disabled={tax === null} onClick={() => setTaxA.mutate({ taxBp: tax } as never)}>
            {t('common.save')}
          </Btn>
        </Card>
      )}
      <h3 className="mb-1 font-bold">{t('city.history')}</h3>
      {d.history.slice(0, 20).map((h, i) => (
        <div key={i} className="text-xs text-white/50">
          {new Date(h.created_at).toLocaleDateString()} · {human(h.kind)}
        </div>
      ))}
    </>
  );
}

export function CitiesScreen({ param }: { param?: string | number }) {
  const { t } = useTranslation();
  const me = useStore((s) => s.me);
  const list = useApi<{ items: CityDTO[] }>('/cities');
  const [view, setView] = useState<number | null>(param ? Number(param) : null);
  const [name, setName] = useState('');
  const found = useAction('POST', '/cities', { invalidate: [['/cities']], idempotent: true, ok: '✓' });
  if (view)
    return (
      <>
        <button className="mb-2 text-sm text-accent" onClick={() => setView(null)}>
          ← {t('common.back')}
        </button>
        <CityView id={view} />
      </>
    );
  if (!list.data) return <Spinner />;
  const loc = me?.profile?.location;
  return (
    <>
      {list.data.items.map((c) => (
        <Card key={c.id} className="mb-2" onClick={() => setView(c.id)}>
          <div className="flex justify-between">
            <span className="font-bold">{c.name}</span>
            <span className="text-xs text-white/50">👥 {fmt(c.population)}</span>
          </div>
          <div className="text-xs text-white/50">
            {t('city.mayor')}: {c.mayorName ?? '—'} · {c.chunks} ▦
          </div>
        </Card>
      ))}
      {me?.flags.city_founding && loc && (
        <Card className="mt-3">
          <div className="mb-1 font-semibold">{t('city.found')}</div>
          <p className="mb-2 text-xs text-white/50">
            {fmt(DEFAULT_CONFIG.cityFoundFee)} PC · {t('common.lv', { n: DEFAULT_CONFIG.cityMinLevel })}+ · ({Math.floor(loc.x / CHUNK_SIZE)}, {Math.floor(loc.y / CHUNK_SIZE)})
          </p>
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={20} placeholder={t('create.name')} />
          <Btn
            small
            tone="gold"
            className="mt-2 w-full"
            disabled={name.trim().length < 3 || (me.profile?.level ?? 0) < DEFAULT_CONFIG.cityMinLevel}
            onClick={() => found.mutate({ name: name.trim(), cx: Math.floor(loc.x / CHUNK_SIZE), cy: Math.floor(loc.y / CHUNK_SIZE), coat: { shape: 0, primary: 0, secondary: 1, symbol: 0 }, description: '' } as never)}
          >
            {t('city.found')}
          </Btn>
        </Card>
      )}
    </>
  );
}

// ---------------- Project detail ----------------

export function ProjectScreen({ param }: { param?: string | number }) {
  const q = useApi<{ project: ProjectDTO }>(`/projects/${param}`);
  const { t } = useTranslation();
  if (!q.data) return <Spinner />;
  const p = q.data.project;
  return (
    <>
      <Card className="mb-3">
        <div className="font-bold">{p.title}</div>
        <div className="text-xs text-white/50">
          {p.status} {p.completeAt ? `· ${duration(p.completeAt - serverNow())}` : ''}
        </div>
      </Card>
      {p.requirements.map((r) => (
        <div key={r.resource} className="mb-2">
          <div className="flex justify-between text-sm">
            <span>{nameOf(r.resource)}</span>
            <span>
              {fmt(r.contributed)} / {fmt(r.required)}
            </span>
          </div>
          <Bar value={r.contributed} max={r.required} />
        </div>
      ))}
      <h3 className="mb-1 mt-3 font-bold">{t('building.contribute')}</h3>
      {p.contributors.map((c, i) => (
        <Row key={i} label={c.name} value={fmt(c.value)} />
      ))}
    </>
  );
}
