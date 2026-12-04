import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Bike, Building2, Bus, Car, DoorOpen, FastForward, Footprints, Hammer, Sparkles, Car as Taxi } from 'lucide-react';
import { BUILDINGS, RECIPES, RIDES_PER_DAY, canBeHq, getBuilding, interiorFor, isHomeType, maxCycles, type BuildingDTO, type PlotDTO, type ProjectDTO, type PublicProfileDTO } from '@parallel/shared';
import { post, serverNow } from '../lib/api';
import { refreshMe, useAction, useApi } from '../lib/hooks';
import { nameOf } from '../lib/names';
import { bus, useStore } from '../lib/store';
import { Avatar, Bar, Btn, Card, Empty, ItemIcon, Num, Row, Sheet, Spinner, duration, fmt } from '../ui/kit';
import { BusinessPanel } from './business';
import { ShopPanel } from './market';
import { ShiftPanel } from './work';

const MODES = [
  { id: 'walk', icon: Footprints, label: 'building.goWalk' },
  { id: 'bicycle', icon: Bike, label: 'building.goBike', item: 'vehicle_bicycle' },
  { id: 'bus', icon: Bus, label: 'building.goBus' },
  { id: 'taxi', icon: Taxi, label: 'building.goTaxi' },
  { id: 'car', icon: Car, label: 'building.goCar', item: 'vehicle_car' },
] as const;

/** Travel action. With teleport travel the button simply carries the destination's name: tap it to be there. */
/** Open-air ride: a ticket to the city, a little energy back (server checks place, price and the daily limit). */
function RidePanel({ id, here, ride }: { id: number; here: boolean; ride: { price: number; energy: number } }) {
  const { t } = useTranslation();
  const go = useAction<{ gained: number; ridesLeft: number }>('POST', `/rides/${id}`, {
    idempotent: true,
    ok: (r) => t('ride.done', { energy: r.gained, left: r.ridesLeft }),
  });
  return (
    <Card className="mt-3">
      <div className="text-[12.5px] text-white/70">{t('ride.hint', { n: RIDES_PER_DAY })}</div>
      <Btn className="mt-2 w-full" tone="gold" disabled={!here || go.isPending} onClick={() => go.mutate({} as never)}>
        {t('ride.go', { price: ride.price, energy: ride.energy })}
      </Btn>
      {!here && <div className="mt-1.5 text-[11.5px] text-muted">{t('building.notHere')}</div>}
    </Card>
  );
}

function TravelButtons({ buildingId, plotId, label }: { buildingId?: number; plotId?: number; label: string }) {
  const { t } = useTranslation();
  const close = useStore((s) => s.close);
  const go = useAction<{ trip: { arriveAt: number } | null }, { mode: string }>('POST', '/travel', {});
  const teleport = useStore((s) => s.me?.teleport ?? true);
  const inv = useApi<{ items: { itemId: string }[] }>(teleport ? null : '/inventory');
  const owned = new Set(inv.data?.items.map((i) => i.itemId));
  if (teleport)
    return (
      <Btn
        className="w-full"
        disabled={go.isPending}
        onClick={() =>
          go.mutate({ mode: 'walk', ...(buildingId ? { buildingId } : { plotId }) } as never, {
            onSuccess: () => {
              close();
              bus.dispatchEvent(new CustomEvent('follow'));
            },
          })
        }
      >
        <span className="flex items-center justify-center gap-1.5">
          <Sparkles size={16} /> <span className="truncate">{label}</span>
        </span>
      </Btn>
    );
  return (
    <div className="grid grid-cols-3 gap-2">
      {MODES.filter((m) => !('item' in m) || owned.has(m.item) || (m.id === 'car' && [...owned].some((i) => i.startsWith('vehicle_') && i.includes('car')))).map((m) => (
        <Btn
          key={m.id}
          tone={m.id === 'walk' ? 'primary' : 'ghost'}
          small
          disabled={go.isPending}
          onClick={() =>
            go.mutate(
              { mode: m.id, ...(buildingId ? { buildingId } : { plotId }) } as never,
              {
                onSuccess: () => {
                  close();
                  bus.dispatchEvent(new CustomEvent('follow'));
                },
              },
            )
          }
        >
          <span className="flex items-center justify-center gap-1">
            <m.icon size={15} /> {t(m.label)}
          </span>
        </Btn>
      ))}
    </div>
  );
}

function ProjectPanel({ projectId }: { projectId: number }) {
  const { t } = useTranslation();
  const q = useApi<{ project: ProjectDTO }>(`/projects/${projectId}`, { refetchInterval: 15_000 });
  const inv = useApi<{ items: { itemId: string; qty: number }[] }>('/inventory');
  const [pc, setPc] = useState(0);
  const give = useAction('POST', `/projects/${projectId}/contribute`, { invalidate: [[`/projects/${projectId}`], ['/inventory']], ok: '✓', idempotent: true });
  const speed = useAction('POST', `/projects/${projectId}/speedup`, { invalidate: [[`/projects/${projectId}`], ['/inventory']], ok: '⏩' });
  const tokens = inv.data?.items.find((i) => i.itemId === 'token_speedup')?.qty ?? 0;
  const p = q.data?.project;
  if (!p) return <Spinner />;
  const now = serverNow();
  return (
    <Card className="mt-3">
      <div className="mb-2 flex items-center gap-2 font-semibold">
        <Hammer size={16} /> {p.status === 'building' ? t('building.underConstruction') : t('building.progress')}
      </div>
      {p.status === 'building' && p.completeAt && (
        <>
          <Bar value={p.buildSeconds * 1000 - (p.completeAt - now)} max={p.buildSeconds * 1000} color="#fbbf24" />
          <div className="mt-1 flex items-center justify-between gap-2 text-xs text-white/60">
            <span>{duration(p.completeAt - now)}</span>
            {tokens > 0 && p.completeAt > now && (
              <Btn small tone="gold" disabled={speed.isPending} onClick={() => speed.mutate({} as never)}>
                <FastForward size={14} /> {t('premium.speedup', { n: tokens })}
              </Btn>
            )}
          </div>
        </>
      )}
      {p.status === 'funding' &&
        p.requirements.map((r) => {
          const have = r.resource === 'pc' ? null : inv.data?.items.find((i) => i.itemId === r.resource)?.qty ?? 0;
          const left = r.required - r.contributed;
          return (
            <div key={r.resource} className="mb-2">
              <div className="mb-1 flex items-center justify-between text-sm">
                <span className="flex items-center gap-2">
                  {r.resource !== 'pc' && <ItemIcon id={r.resource} size={22} />}
                  {nameOf(r.resource)}
                </span>
                <span>
                  {fmt(r.contributed)} / {fmt(r.required)}
                </span>
              </div>
              <Bar value={r.contributed} max={r.required} color={r.resource === 'pc' ? '#fbbf24' : '#34d399'} />
              {left > 0 && r.resource !== 'pc' && (have ?? 0) > 0 && (
                <Btn small tone="ghost" className="mt-1" onClick={() => give.mutate({ items: [{ itemId: r.resource, qty: Math.min(left, have ?? 0) }] } as never)}>
                  {t('building.contribute')} ×{Math.min(left, have ?? 0)}
                </Btn>
              )}
              {left > 0 && r.resource === 'pc' && (
                <div className="mt-1 flex items-center gap-2">
                  <Num value={pc || Math.min(left, 500)} max={left} onChange={setPc} />
                  <Btn small tone="gold" onClick={() => give.mutate({ pc: pc || Math.min(left, 500) } as never)}>
                    {t('building.contribute')}
                  </Btn>
                </div>
              )}
            </div>
          );
        })}
      {p.contributors.length > 0 && (
        <div className="mt-2 text-xs text-white/50">
          {p.contributors
            .slice(0, 6)
            .map((c) => c.name)
            .join(' · ')}
        </div>
      )}
    </Card>
  );
}

function ProductionPanel({ b, batch }: { b: BuildingDTO; batch: { recipeId: string; cycles: number; completeAt: number; outputs: Record<string, number> } | null }) {
  const { t } = useTranslation();
  const def = getBuilding(b.type);
  const [recipe, setRecipe] = useState(def?.recipes?.[0] ?? '');
  const [cycles, setCycles] = useState(5);
  const start = useAction('POST', `/buildings/${b.id}/production`, { invalidate: [[`/world/buildings/${b.id}`], ['/inventory']], ok: '✓' });
  const collect = useAction('POST', `/buildings/${b.id}/production/collect`, { invalidate: [[`/world/buildings/${b.id}`], ['/inventory']], ok: '✓' });
  const speed = useAction('POST', `/buildings/${b.id}/production/speedup`, { invalidate: [[`/world/buildings/${b.id}`], ['/inventory']], ok: '⏩' });
  const inv = useApi<{ items: { itemId: string; qty: number }[] }>('/inventory');
  const tokens = inv.data?.items.find((i) => i.itemId === 'token_speedup')?.qty ?? 0;
  if (!def?.recipes?.length) return null;
  const now = serverNow();
  const r = RECIPES.find((x) => x.id === recipe);
  return (
    <Card className="mt-3">
      <div className="mb-2 font-semibold">{t('building.production')}</div>
      {batch ? (
        <>
          <div className="mb-1 text-sm">
            {nameOf(batch.recipeId)} × {batch.cycles}
          </div>
          <Bar value={now > batch.completeAt ? 1 : 0.5} max={1} color="#34d399" />
          {now >= batch.completeAt ? (
            <Btn small tone="mint" className="mt-2" onClick={() => collect.mutate({} as never)}>
              {t('common.collect')}
            </Btn>
          ) : (
            <div className="mt-1 flex items-center justify-between gap-2 text-xs text-white/60">
              <span>{duration(batch.completeAt - now)}</span>
              {tokens > 0 && (
                <Btn small tone="gold" disabled={speed.isPending} onClick={() => speed.mutate({} as never)}>
                  <FastForward size={14} /> {t('premium.speedup', { n: tokens })}
                </Btn>
              )}
            </div>
          )}
        </>
      ) : (
        <>
          <div className="mb-2 flex flex-wrap gap-1.5">
            {def.recipes.map((id) => (
              <button key={id} onClick={() => setRecipe(id)} className={`rounded-xl px-2 py-1 text-xs ${recipe === id ? 'bg-accent' : 'bg-white/10'}`}>
                {nameOf(id)}
              </button>
            ))}
          </div>
          {r && (
            <div className="mb-2 text-xs text-white/60">
              {Object.entries(r.inputs)
                .map(([k, v]) => `${v * cycles} ${nameOf(k)}`)
                .join(' + ')}{' '}
              → {Object.entries(r.outputs)
                .map(([k, v]) => `${v * cycles} ${nameOf(k)}`)
                .join(', ')}{' '}
              · {duration(r.seconds * cycles * 1000)}
            </div>
          )}
          <div className="flex items-center gap-2">
            <Num value={cycles} onChange={setCycles} max={maxCycles(b.level)} />
            <Btn small onClick={() => start.mutate({ recipeId: recipe, cycles } as never)}>
              {t('common.go')}
            </Btn>
          </div>
        </>
      )}
    </Card>
  );
}

interface BuildingDetail {
  building: BuildingDTO;
  incomeReady?: number;
  batch?: { recipeId: string; cycles: number; completeAt: number; outputs: Record<string, number> } | null;
  entrance?: { x: number; y: number };
  org?: { id: number; name: string; tagline: string; recruiting: boolean; hiring: string[] };
}

/** Walk in: teleport to the building first if needed, then open its interior. */
function EnterButton({ id, here, home }: { id: number; here: boolean; home: boolean }) {
  const { t } = useTranslation();
  const open = useStore((s) => s.open);
  const [busy, setBusy] = useState(false);
  const enter = async () => {
    setBusy(true);
    try {
      if (!here) {
        await post('/travel', { buildingId: id, mode: 'walk' }).catch(() => undefined);
        await refreshMe().catch(() => undefined);
        bus.dispatchEvent(new CustomEvent('follow'));
      }
      open({ kind: 'interior', id });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Btn tone="mint" className="mb-2 w-full" disabled={busy} onClick={enter}>
      <DoorOpen size={16} /> {home ? t('interior.lookInside') : t('interior.enter')}
    </Btn>
  );
}

export function BuildingSheet({ id }: { id: number }) {
  const { t } = useTranslation();
  const close = useStore((s) => s.close);
  const open = useStore((s) => s.open);
  const setTab = useStore((s) => s.setTab);
  const me = useStore((s) => s.me);
  const q = useApi<BuildingDetail>(`/world/buildings/${id}`, { refetchInterval: 20_000 });
  const collect = useAction('POST', `/buildings/${id}/collect`, { invalidate: [[`/world/buildings/${id}`]], ok: (r: unknown) => `+${(r as { amount?: number }).amount ?? ''} PC` });
  const b = q.data?.building;
  const def = b ? getBuilding(b.type) : undefined;
  const here = !!me?.profile && me.profile.location.buildingId === id && !(me.trip && me.trip.arriveAt > serverNow());
  const mine = b && me?.profile && b.owner.type === 'user' && b.owner.name === me.profile.name;
  const workHere = !!me?.profile?.profession && !!b && b.status === 'active';
  return (
    <Sheet
      floating
      title={b ? (b.name ?? nameOf(b.type)) : '…'}
      onClose={close}
      icon={
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[13px] shadow-[inset_0_-3px_0_#0003]" style={{ background: def?.palette[(b?.variant ?? 0) % (def?.palette.length ?? 1)] ?? '#6366f1' }}>
          <Building2 size={20} className="text-[#10141e]" />
        </div>
      }
    >
      {!b ? (
        <Spinner />
      ) : (
        <>
          <div className="-mt-1 mb-2.5 flex flex-wrap items-center gap-1.5 text-[12px]">
            <span className="chip pl-2 text-reward">{t('common.lv', { n: b.level })}</span>
            <span className="chip pl-2 text-muted">{nameOf(b.type)}</span>
            <span className="chip pl-2 text-muted">
              {t('common.owner')}: <span className="text-text">{b.owner.name ?? 'PARALLEL'}</span>
            </span>
            {b.hq && <span className="chip pl-2 text-cyan">🏢 {t('org.hq')}</span>}
          </div>
          {q.data?.org && (
            <button onClick={() => open({ kind: 'screen', screen: 'org', param: q.data!.org!.id })} className="mb-2.5 block w-full rounded-[14px] border border-primary/25 bg-primary/10 px-3 py-2 text-left">
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-sm font-bold">{q.data.org.name}</span>
                {q.data.org.recruiting && <span className="rounded-full bg-success/15 px-2 py-0.5 text-[10.5px] font-bold text-success">{t('org.recruitingBadge')}</span>}
              </div>
              {q.data.org.tagline && <div className="mt-0.5 text-[12.5px] text-cyan">{q.data.org.tagline}</div>}
              <div className="mt-0.5 text-[11px] text-muted">{t('org.openOrg')} →</div>
            </button>
          )}
          {here ? <div className="mb-2 rounded-[12px] border border-success/25 bg-success/12 px-3 py-1.5 text-sm font-bold text-success">✓ {t('building.youAreHere')}</div> : <TravelButtons buildingId={id} label={t('building.teleport')} />}
          {b.status === 'active' && interiorFor(b.type) && <EnterButton id={id} here={here} home={isHomeType(b.type)} />}
          {b.status === 'active' && def?.ride && <RidePanel id={id} here={here} ride={def.ride} />}
          {b.status === 'construction' && b.projectId && <ProjectPanel projectId={b.projectId} />}
          {b.status === 'active' && def?.shop && (here ? <ShopPanel buildingId={id} /> : <Card className="mt-3 text-sm text-white/60">{t('building.shop')} · {t('building.notHere')}</Card>)}
          {b.status === 'active' && b.type === 'job_center' && here && (
            <Btn className="mt-3 w-full" onClick={() => setTab('work')}>
              {t('building.jobCenter')}
            </Btn>
          )}
          {b.status === 'active' && b.type === 'bank' && (
            <Btn className="mt-3 w-full" tone="gold" onClick={() => open({ kind: 'screen', screen: 'bank' })}>
              {t('building.bank')}
            </Btn>
          )}
          {b.status === 'active' && (b.type === 'construction_center' || b.type === 'city_hall') && (
            <Btn className="mt-3 w-full" tone="ghost" onClick={() => open({ kind: 'screen', screen: b.type === 'city_hall' ? 'city' : 'projects', param: b.type === 'city_hall' ? 1 : undefined })}>
              {b.type === 'city_hall' ? t('building.cityHall') : t('building.projects')}
            </Btn>
          )}
          {workHere && here && <ShiftPanel buildingId={id} buildingType={b.type} />}
          {mine && (q.data?.incomeReady ?? 0) > 0 && (
            <Card className="mt-3 flex items-center justify-between">
              <span className="text-sm">
                {t('building.income')}: <b className="text-gold">{fmt(q.data!.incomeReady!)} PC</b>
              </span>
              <Btn small tone="gold" onClick={() => collect.mutate({} as never)}>
                {t('common.collect')}
              </Btn>
            </Card>
          )}
          {mine && b.status === 'active' && <ProductionPanel b={b} batch={q.data?.batch ?? null} />}
          {b.status === 'active' && <BusinessPanel id={id} />}
          {mine && b.status === 'active' && !me?.profile?.orgId && def && canBeHq(b.type, def.category) && (
            <Card className="mt-3">
              <p className="mb-2 text-[12.5px] text-white/65">{t('org.hereHint')}</p>
              <Btn small className="w-full" onClick={() => open({ kind: 'screen', screen: 'org', param: `hq:${id}` })}>
                🏢 {t('org.foundHere')}
              </Btn>
            </Card>
          )}
          <div className="mt-4 flex justify-end">
            <button className="text-xs text-white/40" onClick={() => open({ kind: 'screen', screen: 'report', param: `building:${id}` })}>
              ⚑ {t('report.title')}
            </button>
          </div>
        </>
      )}
    </Sheet>
  );
}

export function PlotSheet({ id }: { id: number }) {
  const { t } = useTranslation();
  const close = useStore((s) => s.close);
  const me = useStore((s) => s.me);
  const q = useApi<{ plot: PlotDTO }>(`/plots/${id}`);
  const buy = useAction('POST', `/plots/${id}/buy`, { invalidate: [[`/plots/${id}`]], ok: '✓', idempotent: true });
  const build = useAction<{ projectId: number }, { buildingType: string }>('POST', '/construction', { invalidate: [[`/plots/${id}`]], ok: '🏗' });
  const p = q.data?.plot;
  const level = me?.profile?.level ?? 1;
  const owned = p?.status === 'owned' && p.owner?.type === 'user' && p.owner.name === me?.profile?.name;
  const after = () => bus.dispatchEvent(new CustomEvent('refresh-chunks'));
  return (
    <Sheet title={t('plot.title')} onClose={close} tall={owned && !p?.buildingId} floating={!(owned && !p?.buildingId)}>
      {!p ? (
        <Spinner />
      ) : (
        <>
          <Row label={t('common.price')} value={`${fmt(p.price)} PC`} />
          <Row label={t('common.status')} value={p.status === 'available' ? t('plot.forSale') : t('plot.owned', { name: p.owner?.name ?? '?' })} />
          <div className="my-3">
            <TravelButtons plotId={id} label={t('building.teleport')} />
          </div>
          {p.status === 'available' && (
            <Btn tone="gold" className="w-full" disabled={buy.isPending} onClick={() => buy.mutate({} as never, { onSuccess: after })}>
              {t('plot.buy')} · {fmt(p.price)} PC
            </Btn>
          )}
          {owned && !p.buildingId && (
            <>
              <h3 className="mb-2 mt-4 font-bold">{t('plot.chooseBuilding')}</h3>
              <div className="grid grid-cols-1 gap-2">
                {BUILDINGS.filter((d) => d.buildable).map((d) => (
                  <Card key={d.id} className={level < d.minLevel ? 'opacity-40' : ''}>
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold">{nameOf(d.id)}</div>
                        <div className="text-xs text-white/60">
                          {fmt(d.cost.pc)} PC
                          {Object.entries(d.cost.items).map(([k, v]) => ` · ${v} ${nameOf(k)}`)} · {duration(d.buildSeconds * 1000)}
                          {level < d.minLevel && ` · ${t('common.lv', { n: d.minLevel })}`}
                        </div>
                      </div>
                      <Btn small disabled={level < d.minLevel || build.isPending} onClick={() => build.mutate({ plotId: id, buildingType: d.id, variant: Math.floor(Math.random() * 4) } as never, { onSuccess: () => (after(), close()) })}>
                        {t('plot.build')}
                      </Btn>
                    </div>
                  </Card>
                ))}
              </div>
            </>
          )}
        </>
      )}
    </Sheet>
  );
}

export function TerritorySheet({ param }: { param: string }) {
  const { t } = useTranslation();
  const close = useStore((s) => s.close);
  const [cx, cy] = param.split(':').map(Number) as [number, number];
  const q = useApi<{ requirements: { pc: number; items: Record<string, number> }; biome: string }>(`/expansion/quote?cx=${cx}&cy=${cy}`);
  const start = useAction('POST', '/expansion', { ok: '🗺' });
  return (
    <Sheet floating title={t('territory.title')} onClose={close}>
      <p className="mb-3 text-sm text-white/70">{t('territory.desc')}</p>
      {q.data && (
        <Card>
          <div className="mb-1 text-xs uppercase text-white/50">
            {t('territory.quote')} · {q.data.biome}
          </div>
          <Row label="PC" value={fmt(q.data.requirements.pc)} />
          {Object.entries(q.data.requirements.items).map(([k, v]) => (
            <Row key={k} label={nameOf(k)} value={fmt(v)} />
          ))}
        </Card>
      )}
      <Btn className="mt-3 w-full" onClick={() => start.mutate({ cx, cy } as never, { onSuccess: () => (bus.dispatchEvent(new CustomEvent('refresh-chunks')), close()) })}>
        {t('territory.start')}
      </Btn>
    </Sheet>
  );
}

export function PlayerSheet({ publicId }: { publicId: string }) {
  const { t } = useTranslation();
  const close = useStore((s) => s.close);
  const open = useStore((s) => s.open);
  const q = useApi<{ profile: PublicProfileDTO }>(`/players/${publicId}`);
  const add = useAction('POST', '/friends/request', { invalidate: [[`/players/${publicId}`]], ok: '✓' });
  const block = useAction('POST', `/friends/${publicId}/block`, { invalidate: [[`/players/${publicId}`]], ok: '✓' });
  const p = q.data?.profile;
  return (
    <Sheet floating title={p?.name ?? '…'} onClose={close}>
      {!p ? (
        <Spinner />
      ) : (
        <>
          <div className="mb-3 flex items-center gap-4">
            <div className="rounded-[18px] bg-gradient-to-b from-primary/35 to-transparent px-2 pt-1">
              <Avatar look={p.appearance} size={96} />
            </div>
            <div className="text-sm">
              <div className="text-lg font-bold">{p.name}</div>
              <div className="text-white/60">{t('common.lv', { n: p.level })}</div>
              {p.profession && <div>{nameOf(p.profession)}</div>}
              {p.city && <div className="text-white/60">🏙 {p.city.name}</div>}
              {p.org && <div className="text-white/60">🏢 {p.org.name}</div>}
              {p.supporter && <div className="text-gold">★ Supporter</div>}
              <div className="mt-1 font-mono text-xs text-white/40">ID {p.publicId}</div>
            </div>
          </div>
          {p.achievements.length > 0 && <div className="mb-3 flex flex-wrap gap-1">{p.achievements.slice(0, 12).map((a) => <span key={a} className="rounded-full bg-white/10 px-2 py-0.5 text-xs">{a.replace(/^title:/, '🏅 ')}</span>)}</div>}
          {p.friendship !== 'self' && (
            <div className="grid grid-cols-2 gap-2">
              {p.friendship === 'none' || p.friendship === 'pending_in' ? (
                <Btn small onClick={() => add.mutate({ player: p.publicId } as never)}>
                  {p.friendship === 'pending_in' ? t('friends.accept') : t('friends.add')}
                </Btn>
              ) : (
                <Btn small tone="ghost" disabled>
                  {p.friendship === 'friends' ? '✓' : '…'}
                </Btn>
              )}
              <Btn small tone="ghost" onClick={() => open({ kind: 'screen', screen: 'trades', param: p.publicId })}>
                {t('trade.offer')}
              </Btn>
              <Btn small tone="ghost" onClick={() => open({ kind: 'screen', screen: 'chat', param: p.publicId })}>
                💬 {t('chat.open')}
              </Btn>
              <Btn small tone="ghost" onClick={() => block.mutate({} as never)}>
                {t('friends.block')}
              </Btn>
              <Btn small tone="ghost" onClick={() => open({ kind: 'screen', screen: 'report', param: `player:${p.publicId}` })}>
                ⚑ {t('report.title')}
              </Btn>
            </div>
          )}
          {p.hidden && <Empty />}
        </>
      )}
    </Sheet>
  );
}

