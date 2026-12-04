import { useEffect, useRef, useState } from 'react';
import { useApi } from '../lib/hooks';
import { bus, useStore } from '../lib/store';
import { World3D } from './World3D';

const LAST_WORK = 'parallel.lastWork';

/** Mounts the 3D world; React overlays the UI on top. Re-mounts when graphics quality changes. */
export function GameCanvas() {
  const ref = useRef<HTMLDivElement>(null);
  const world = useRef<World3D | null>(null);
  const [gen, setGen] = useState(0);
  const profession = useStore((s) => s.me?.profile?.profession ?? null);
  // "my work" marker: the active shift, else the last place I worked, else the nearest workplace
  const jobs = useApi<{ activeShift: { buildingId: number } | null; workplaces: { id: number }[] }>(profession ? '/jobs' : null, { refetchInterval: 60_000 });
  const active = jobs.data?.activeShift?.buildingId ?? null;
  const nearest = jobs.data?.workplaces[0]?.id ?? null;
  useEffect(() => {
    const on = () => setGen((g) => g + 1);
    bus.addEventListener('gfx', on);
    return () => bus.removeEventListener('gfx', on);
  }, []);
  useEffect(() => {
    if (!ref.current) return;
    const w = new World3D(ref.current, { onDowngrade: () => setTimeout(() => setGen((g) => g + 1), 0) });
    world.current = w;
    return () => {
      world.current = null;
      w.dispose();
    };
  }, [gen]);
  useEffect(() => {
    if (active !== null) localStorage.setItem(LAST_WORK, String(active));
    const last = Number(localStorage.getItem(LAST_WORK)) || null;
    const ids = profession ? [active, last, nearest].filter((x): x is number => x !== null) : [];
    world.current?.setWork([...new Set(ids)]);
  }, [profession, active, nearest, gen]);
  return <div ref={ref} className="absolute inset-0 touch-none overflow-hidden" />;
}
