import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Bell, Cloud, CloudFog, CloudLightning, CloudRain, CloudSnow, Crown, Moon, Rocket, Sun, Wind, Zap } from 'lucide-react';
import type { BoostKind } from '@parallel/shared';
import { serverNow } from '../lib/api';
import { bus, useStore } from '../lib/store';
import { Avatar, duration, fmt } from './kit';

const WEATHER_ICON = { clear: Sun, cloudy: Cloud, rain: CloudRain, snow: CloudSnow, fog: CloudFog, wind: Wind, storm: CloudLightning } as const;

export function Hud() {
  const { t } = useTranslation();
  const me = useStore((s) => s.me);
  const open = useStore((s) => s.open);
  const setTab = useStore((s) => s.setTab);
  const [clock, setClock] = useState({ hour: 12, minute: 0, phase: 'day', weather: 'clear' as keyof typeof WEATHER_ICON });
  const [, force] = useState(0);
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent).detail;
      setClock((c) => (Math.floor(c.minute / 5) === Math.floor(d.minute / 5) && c.weather === d.weather ? c : d));
    };
    bus.addEventListener('clock', on);
    const id = setInterval(() => force((x) => x + 1), 1000);
    return () => {
      bus.removeEventListener('clock', on);
      clearInterval(id);
    };
  }, []);
  const p = me?.profile;
  if (!p) return null;
  const now = serverNow();
  // Display-only extrapolation; the server recomputes energy on every action.
  const perPoint = p.energy < p.energyMax ? (p.energyFullAt - me.serverTime) / (p.energyMax - p.energy) : 1;
  const energy = Math.min(p.energyMax, p.energy + (p.energy < p.energyMax ? Math.floor((now - me.serverTime) / Math.max(1, perPoint)) : 0));
  const W = WEATHER_ICON[clock.weather] ?? Sun;
  const night = clock.phase === 'night';
  const hh = String(Math.floor(clock.hour)).padStart(2, '0');
  const mm = String(clock.minute).padStart(2, '0');
  const boosts = (Object.entries(p.boosts ?? {}) as [BoostKind, number][]).filter(([, until]) => until > now);
  const xpP = p.xpForNext > p.xpForCurrent ? (p.xp - p.xpForCurrent) / (p.xpForNext - p.xpForCurrent) : 1;
  return (
    <div className="safe-top pointer-events-none absolute inset-x-0 top-0 z-20 px-2.5 pt-2">
      <div className="flex items-stretch gap-1.5">
        <div className="glass pointer-events-auto flex min-w-0 flex-1 items-center gap-2 rounded-[18px] py-1 pl-1 pr-2">
          <button className="relative shrink-0" onClick={() => setTab('character')} aria-label={t('nav.character')}>
            <div className="flex h-10 w-10 items-end justify-center overflow-hidden rounded-[13px] bg-gradient-to-br from-primary/70 to-cyan/40">
              <Avatar look={p.appearance} size={46} className="-mb-3" />
            </div>
            <span className="num absolute -bottom-1 -right-1 min-w-[18px] rounded-[7px] border border-[#10141e] bg-reward px-1 text-center text-[10px] leading-[15px] font-black text-[#1c1405]">{p.level}</span>
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-[13px] leading-4 font-extrabold">{p.name}</span>
              {(p.vipUntil ?? 0) > now && <Crown size={12} className="shrink-0 text-reward" aria-label="VIP" />}
            </div>
            <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-white/8">
              <div className="h-full rounded-full bg-gradient-to-r from-primary to-cyan" style={{ width: `${Math.round(xpP * 100)}%` }} />
            </div>
            <div className="mt-1 flex items-center gap-1.5">
              <span className="chip text-reward">
                <span className="chip-ico bg-reward/20">◎</span>
                {fmt(me.wallet?.balance ?? 0)}
              </span>
              <span className="chip text-success">
                <span className="chip-ico bg-success/20">
                  <Zap size={10} />
                </span>
                {energy}/{p.energyMax}
              </span>
            </div>
          </div>
        </div>
        <div className="glass pointer-events-auto flex shrink-0 flex-col items-center justify-center rounded-[18px] px-2.5">
          <span className="num flex items-center gap-1 text-[13px] font-extrabold">
            {night ? <Moon size={13} className="text-cyan" /> : <W size={13} className="text-reward" />} {hh}:{mm}
          </span>
          <span className="text-[10px] font-semibold text-muted">{t(`weather.${clock.weather}`)}</span>
        </div>
        <button className="glass pointer-events-auto relative flex w-11 shrink-0 items-center justify-center rounded-[18px]" onClick={() => open({ kind: 'screen', screen: 'notifications' })} aria-label="notifications">
          <Bell size={18} />
          {me.unreadNotifications > 0 && <span className="num absolute right-1 top-1 min-w-4 rounded-full bg-danger px-1 text-center text-[10px] leading-4 font-bold">{Math.min(99, me.unreadNotifications)}</span>}
        </button>
      </div>
      {boosts.length > 0 && (
        <button className="glass pointer-events-auto mx-auto mt-2 flex w-fit items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold" onClick={() => open({ kind: 'screen', screen: 'premium' })}>
          <Rocket size={12} className="text-cyan" />
          {boosts.map(([k, until]) => (
            <span key={k} className="num">
              {t(`premium.boostShort.${k}`)} · {duration(until - now)}
            </span>
          ))}
        </button>
      )}
      {me.trip && me.trip.arriveAt > now && (
        <div className="glass toast-in pointer-events-auto mx-auto mt-2 w-fit rounded-full px-3 py-1 text-xs font-bold">
          <span className="text-cyan">●</span> {t('hud.arrive', { t: duration(me.trip.arriveAt - now) })}
        </div>
      )}
    </div>
  );
}
