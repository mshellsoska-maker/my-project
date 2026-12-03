import { useEffect, useRef, useState } from 'react';
import { bus } from '../lib/store';
import { World3D } from './World3D';

/** Mounts the 3D world; React overlays the UI on top. Re-mounts when graphics quality changes. */
export function GameCanvas() {
  const ref = useRef<HTMLDivElement>(null);
  const [gen, setGen] = useState(0);
  useEffect(() => {
    const on = () => setGen((g) => g + 1);
    bus.addEventListener('gfx', on);
    return () => bus.removeEventListener('gfx', on);
  }, []);
  useEffect(() => {
    if (!ref.current) return;
    const world = new World3D(ref.current, { onDowngrade: () => setTimeout(() => setGen((g) => g + 1), 0) });
    return () => world.dispose();
  }, [gen]);
  return <div ref={ref} className="absolute inset-0 touch-none overflow-hidden" />;
}
