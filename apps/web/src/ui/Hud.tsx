import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Bell, Cloud, CloudFog, CloudLightning, CloudRain, CloudSnow, Moon, Sun, Wind, Zap } from 'lucide-react';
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
  const xpP = p.xpForNext > p.xpForCurrent ? (p.xp - p.xpForCurrent) / (p.xpForNext - p.xpForCurrent) : 1;
  return (
    <div className="safe-top pointer-events-none absolute inset-x-0 top-0 z-20 px-2 pt-2">
      <div className="pointer-events-auto glass flex items-center gap-2 rounded-2xl px-2 py-1.5">
        <button className="relative" onClick={() => setTab('character')}>
          <div className="flex h-11 w-11 items-end justify-center overflow-hidden rounded-xl bg-accent/30">
            <Avatar look={p.appearance} size={50} className="-mb-3" />
          </div>
          <span className="absolute -bottom-1 -right-1 rounded-md bg-gold px-1 text-[10px] font-black text-ink">{p.level}</span>
        </button>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-bold leading-tight">{p.name}</div>
          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
            <div className="h-full rounded-full bg-gold" style={{ width: `${Math.round(xpP * 100)}%` }} />
          </div>
          <div className="mt-1 flex items-center gap-2 text-xs">
            <span className="flex items-center gap-0.5 font-semibold text-gold">◎ {fmt(me.wallet?.balance ?? 0)}</span>
            <span className="flex items-center gap-0.5 font-semibold text-mint">
              <Zap size={12} /> {energy}/{p.energyMax}
            </span>
          </div>
        </div>
        <div className="flex flex-col items-end text-xs">
          <span className="flex items-center gap-1 font-bold">
            {night ? <Moon size={13} /> : <W size={13} />} {hh}:{mm}
          </span>
          <span className="text-white/60">{t(`weather.${clock.weather}`)}</span>
        </div>
        <button className="relative rounded-xl bg-white/10 p-2" onClick={() => open({ kind: 'screen', screen: 'notifications' })} aria-label="notifications">
          <Bell size={18} />
          {me.unreadNotifications > 0 && <span className="absolute -right-1 -top-1 min-w-4 rounded-full bg-coral px-1 text-center text-[10px] font-bold">{Math.min(99, me.unreadNotifications)}</span>}
        </button>
      </div>
      {me.trip && me.trip.arriveAt > now && (
        <div className="pointer-events-auto glass mx-auto mt-2 w-fit rounded-full px-3 py-1 text-xs font-semibold">
          🚶 {t('hud.arrive', { t: duration(me.trip.arriveAt - now) })}
        </div>
      )}
    </div>
  );
}
