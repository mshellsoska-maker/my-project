import { useEffect, useRef } from 'react';
import { World3D } from './World3D';

/** Mounts the 3D world once; React overlays the UI on top. */
export function GameCanvas() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    const world = new World3D(ref.current);
    return () => world.dispose();
  }, []);
  return <div ref={ref} className="absolute inset-0 touch-none overflow-hidden" />;
}
