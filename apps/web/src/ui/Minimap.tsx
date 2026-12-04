import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Crosshair, Map as MapIcon, Minus, Plus, X } from 'lucide-react';
import { NOVA_CITY, Tile, getBuilding, type BuildingCategory } from '@parallel/shared';
import { inNovaCity, novaSystemBuildings, resolveTile } from '@parallel/world-generator';
import { TILE_COLORS } from '../game/three/chunk';
import { bus, useStore } from '../lib/store';

/**
 * Minimap of Nova City. Drawn as a diamond, the way the isometric camera sees the city (it looks from the
 * south-east, so world +x points right-down and +y left-down). The map is generated on the client from the
 * same deterministic layout the server uses; it shows streets, districts, buildings, the camera and you.
 */

const CAT: Record<BuildingCategory, string> = {
  residential: '#f2a65a',
  commercial: '#8b93ff',
  civic: '#f4f1ea',
  industrial: '#8d99a8',
  storage: '#8d99a8',
  transport: '#5ad1e6',
  park: '#5fbf6a',
};
const LEGEND: [BuildingCategory | 'lot', string][] = [
  ['residential', CAT.residential],
  ['commercial', CAT.commercial],
  ['civic', CAT.civic],
  ['industrial', CAT.industrial],
  ['transport', CAT.transport],
  ['lot', TILE_COLORS[Tile.LOT]!],
];
const ISO_Y = 0.58;

/** 1 px per tile, top-down; rotated when drawn. */
function cityImage(): HTMLCanvasElement {
  const n = NOVA_CITY.size;
  const c = document.createElement('canvas');
  c.width = n;
  c.height = n;
  const g = c.getContext('2d')!;
  const img = g.createImageData(n, n);
  const rgb = new Map<number, [number, number, number]>();
  const col = (t: number) => {
    let v = rgb.get(t);
    if (!v) {
      const h = (TILE_COLORS[t] ?? '#7cc35a').slice(1);
      v = [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
      rgb.set(t, v);
    }
    return v;
  };
  const wild = () => 'wild' as const;
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const wx = NOVA_CITY.originX + x;
      const wy = NOVA_CITY.originY + y;
      const [r, gg, b] = col(inNovaCity(wx, wy) ? resolveTile(0, wx, wy, wild).tile : Tile.GRASS);
      const i = (y * n + x) * 4;
      img.data[i] = r;
      img.data[i + 1] = gg;
      img.data[i + 2] = b;
      img.data[i + 3] = 255;
    }
  g.putImageData(img, 0, 0);
  for (const s of novaSystemBuildings()) {
    g.fillStyle = CAT[getBuilding(s.type)?.category ?? 'civic'];
    g.fillRect(s.x - NOVA_CITY.originX, s.y - NOVA_CITY.originY, s.w, s.d);
  }
  return c;
}

/** Screen ↔ world mapping for a map of size w×h centred on (cx, cy) with `scale` px per tile. */
function matrix(w: number, h: number, cx: number, cy: number, scale: number) {
  return new DOMMatrix()
    .translate(w / 2, h / 2)
    .scale(1, ISO_Y)
    .rotate(45)
    .scale(scale)
    .translate(-cx, -cy);
}

function draw(cv: HTMLCanvasElement, base: HTMLCanvasElement, cx: number, cy: number, scale: number, me: { x: number; y: number } | null, cam: { x: number; y: number } | null) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = cv.clientWidth;
  const h = cv.clientHeight;
  if (cv.width !== Math.round(w * dpr)) cv.width = Math.round(w * dpr);
  if (cv.height !== Math.round(h * dpr)) cv.height = Math.round(h * dpr);
  const g = cv.getContext('2d')!;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, cv.width, cv.height);
  const m = new DOMMatrix().scale(dpr).multiply(matrix(w, h, cx, cy, scale));
  g.setTransform(m);
  g.imageSmoothingEnabled = false;
  g.drawImage(base, NOVA_CITY.originX, NOVA_CITY.originY);
  g.setTransform(1, 0, 0, 1, 0, 0);
  const dot = (x: number, y: number, r: number, fill: string, stroke: string) => {
    const p = m.transformPoint(new DOMPoint(x, y));
    g.beginPath();
    g.arc(p.x, p.y, r * dpr, 0, Math.PI * 2);
    g.fillStyle = fill;
    g.fill();
    g.lineWidth = 2 * dpr;
    g.strokeStyle = stroke;
    g.stroke();
  };
  if (cam) {
    const p = m.transformPoint(new DOMPoint(cam.x, cam.y));
    g.strokeStyle = 'rgba(255,255,255,0.85)';
    g.lineWidth = 1.5 * dpr;
    g.strokeRect(p.x - 7 * dpr, p.y - 5 * dpr, 14 * dpr, 10 * dpr);
  }
  if (me) dot(me.x + 0.5, me.y + 0.5, 4, '#22d3ee', '#0b1220');
}

export function Minimap() {
  const { t } = useTranslation();
  const me = useStore((s) => s.me);
  const tab = useStore((s) => s.tab);
  const sheet = useStore((s) => s.sheet);
  const [big, setBig] = useState(false);
  // the big map: centre and zoom (1 = whole city fits the width)
  const [view, setView] = useState({ x: NOVA_CITY.originX + NOVA_CITY.size / 2, y: NOVA_CITY.originY + NOVA_CITY.size / 2, z: 1.6 });
  const drag = useRef<{ x: number; y: number; moved: boolean; vx: number; vy: number } | null>(null);
  const [cam, setCam] = useState<{ x: number; y: number } | null>(null);
  const small = useRef<HTMLCanvasElement>(null);
  const large = useRef<HTMLCanvasElement>(null);
  const base = useMemo(() => cityImage(), []);
  const loc = me?.profile?.location ?? null;
  const pos = loc ? { x: loc.x, y: loc.y } : null;

  useEffect(() => {
    const on = (e: Event) => setCam((e as CustomEvent<{ x: number; y: number }>).detail);
    bus.addEventListener('camera', on);
    return () => bus.removeEventListener('camera', on);
  }, []);

  const centre = cam ?? pos ?? { x: 32, y: 32 };
  useEffect(() => {
    if (small.current) draw(small.current, base, centre.x, centre.y, 1.15, pos, cam);
  });
  const scaleOf = (cv: HTMLCanvasElement) => ((Math.min(cv.clientWidth, cv.clientHeight / ISO_Y) * 0.96) / (NOVA_CITY.size * Math.SQRT2)) * view.z;
  useEffect(() => {
    const cv = large.current;
    if (!big || !cv) return;
    draw(cv, base, view.x, view.y, scaleOf(cv), pos, cam);
  });

  if (!me?.profile || tab !== 'world' || sheet) return null;

  const lo = NOVA_CITY.originX;
  const hi = NOVA_CITY.originX + NOVA_CITY.size;
  const clampV = (v: { x: number; y: number; z: number }) => ({ x: Math.min(hi, Math.max(lo, v.x)), y: Math.min(hi, Math.max(lo, v.y)), z: Math.min(5, Math.max(1, v.z)) });
  const toWorld = (cv: HTMLCanvasElement, sx: number, sy: number) => matrix(cv.clientWidth, cv.clientHeight, view.x, view.y, scaleOf(cv)).inverse().transformPoint(new DOMPoint(sx, sy));
  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, moved: false, vx: view.x, vy: view.y };
  };
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    if (!d) return;
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6) d.moved = true;
    if (!d.moved) return;
    const cv = e.currentTarget;
    // move the map with the finger: the world point under the finger stays under it
    const inv = matrix(cv.clientWidth, cv.clientHeight, d.vx, d.vy, scaleOf(cv)).inverse();
    const a = inv.transformPoint(new DOMPoint(d.x, d.y));
    const b = inv.transformPoint(new DOMPoint(e.clientX, e.clientY));
    setView((v) => clampV({ ...v, x: d.vx + a.x - b.x, y: d.vy + a.y - b.y }));
  };
  const up = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    drag.current = null;
    if (!d || d.moved) return;
    const cv = e.currentTarget;
    const r = cv.getBoundingClientRect();
    const p = toWorld(cv, e.clientX - r.left, e.clientY - r.top);
    if (!inNovaCity(Math.floor(p.x), Math.floor(p.y))) return;
    bus.dispatchEvent(new CustomEvent('focus', { detail: { x: Math.floor(p.x), y: Math.floor(p.y) } }));
    setBig(false);
  };
  const zoom = (k: number) => setView((v) => clampV({ ...v, z: v.z * k }));
  const openBig = () => {
    const c = cam ?? pos;
    if (c) setView((v) => clampV({ ...v, x: c.x, y: c.y }));
    setBig(true);
  };

  return (
    <>
      <button
        onClick={openBig}
        className="glass absolute right-2.5 z-20 h-[78px] w-[118px] overflow-hidden rounded-[16px] p-0"
        style={{ top: 'calc(max(env(safe-area-inset-top), var(--tg-safe-top, 0px)) + 74px)' }}
        aria-label={t('map.open')}
      >
        <canvas ref={small} className="h-full w-full" />
        <MapIcon size={12} className="absolute bottom-1 right-1.5 text-white/70" />
      </button>
      {big && (
        <div className="absolute inset-0 z-[45] flex flex-col bg-[#0b1018]/95 backdrop-blur-sm" role="dialog" aria-label={t('map.title')}>
          <div className="safe-top flex items-center gap-2 px-3 pt-3">
            <div className="flex-1">
              <div className="text-base font-extrabold">{t('map.title')}</div>
              <div className="text-[11.5px] text-muted">{t('map.hint')}</div>
            </div>
            {pos && (
              <button
                className="flex h-10 items-center gap-1 rounded-[13px] bg-surface px-3 text-[12px] font-bold"
                onClick={() => {
                  bus.dispatchEvent(new CustomEvent('focus', { detail: { x: pos.x, y: pos.y, follow: true } }));
                  setBig(false);
                }}
              >
                <Crosshair size={15} /> {t('map.me')}
              </button>
            )}
            <button className="flex h-10 w-10 items-center justify-center rounded-[13px] bg-surface" onClick={() => setBig(false)} aria-label={t('map.close')}>
              <X size={18} />
            </button>
          </div>
          <div className="relative min-h-0 flex-1">
            <canvas
              ref={large}
              className="h-full w-full touch-none"
              onPointerDown={down}
              onPointerMove={move}
              onPointerUp={up}
              onWheel={(e) => zoom(e.deltaY < 0 ? 1.2 : 1 / 1.2)}
              aria-label={t('map.title')}
            />
            <div className="absolute bottom-3 right-3 flex flex-col gap-1.5">
              <button className="flex h-10 w-10 items-center justify-center rounded-[13px] bg-surface" onClick={() => zoom(1.4)} aria-label={t('map.zoomIn')}>
                <Plus size={18} />
              </button>
              <button className="flex h-10 w-10 items-center justify-center rounded-[13px] bg-surface" onClick={() => zoom(1 / 1.4)} aria-label={t('map.zoomOut')}>
                <Minus size={18} />
              </button>
            </div>
          </div>
          <div className="safe-bottom flex flex-wrap justify-center gap-x-3 gap-y-1 px-3 pb-3 text-[11px] text-white/80">
            <span className="flex items-center gap-1">
              <span className="inline-block h-2.5 w-2.5 rounded-full border-2 border-[#0b1220] bg-cyan" /> {t('map.you')}
            </span>
            {LEGEND.map(([k, c]) => (
              <span key={k} className="flex items-center gap-1">
                <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: c }} /> {t(`map.legend.${k}`)}
              </span>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
