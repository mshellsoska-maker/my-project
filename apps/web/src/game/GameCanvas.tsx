import { useEffect, useRef } from 'react';
import Phaser from 'phaser';
import { WorldScene } from './WorldScene';

/** Mounts the Phaser world once; React overlays the UI on top. */
export function GameCanvas() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    const lowEnd = (navigator.hardwareConcurrency ?? 4) <= 4 || /Android [4-8]/.test(navigator.userAgent);
    const game = new Phaser.Game({
      type: Phaser.AUTO,
      parent: ref.current,
      backgroundColor: '#3a9fd6',
      scale: { mode: Phaser.Scale.RESIZE, width: '100%', height: '100%' },
      resolution: Math.min(window.devicePixelRatio || 1, lowEnd ? 1.5 : 2),
      render: { antialias: true, roundPixels: false, powerPreference: 'high-performance' },
      fps: { target: 60, min: 20 },
      input: { activePointers: 3 },
      scene: [WorldScene],
      banner: false,
    } as Phaser.Types.Core.GameConfig);
    return () => game.destroy(true);
  }, []);
  return <div ref={ref} className="absolute inset-0 touch-none" />;
}
