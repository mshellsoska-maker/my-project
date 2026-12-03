/**
 * Procedural low-poly isometric graphics, drawn on canvases at runtime (no third-party art).
 * Everything is original and generated from code — see ASSET_LICENSES.md.
 */
import type Phaser from 'phaser';
import { Rng } from '@parallel/game-engine';
import { CLOTH_COLORS, HAIR_COLORS, SKIN_TONES, Tile, getBuilding, type Appearance, type BuildingDef } from '@parallel/shared';

export const TW = 64;
export const TH = 32;
const HW = TW / 2;
const HH = TH / 2;

// ---------------- color helpers ----------------
/** Accepts '#rrggbb' and the 'rgb(r,g,b)' strings that shade()/mix() return, so shades can be chained. */
function hexToRgb(h: string): [number, number, number] {
  const m = /^rgb\((\d+),(\d+),(\d+)\)$/.exec(h);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export function shade(h: string, f: number): string {
  const [r, g, b] = hexToRgb(h);
  const k = (v: number) => Math.max(0, Math.min(255, Math.round(f >= 0 ? v + (255 - v) * f : v * (1 + f))));
  return `rgb(${k(r)},${k(g)},${k(b)})`;
}
const mix = (a: string, b: string, t: number) => {
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  return `rgb(${Math.round(r1 + (r2 - r1) * t)},${Math.round(g1 + (g2 - g1) * t)},${Math.round(b1 + (b2 - b1) * t)})`;
};

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = Math.ceil(w);
  c.height = Math.ceil(h);
  return { c, g: c.getContext('2d')! };
}

function poly(g: CanvasRenderingContext2D, pts: number[][], fill: string, stroke?: string) {
  g.beginPath();
  g.moveTo(pts[0]![0]!, pts[0]![1]!);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i]![0]!, pts[i]![1]!);
  g.closePath();
  g.fillStyle = fill;
  g.fill();
  if (stroke) {
    g.strokeStyle = stroke;
    g.lineWidth = 1;
    g.stroke();
  }
}

// ---------------- ground tiles ----------------
export const TILE_COLORS: Record<number, string> = {
  [Tile.GRASS]: '#8fce6a',
  [Tile.FOREST]: '#6fb257',
  [Tile.SAND]: '#ecd9a0',
  [Tile.WATER]: '#5cc3e8',
  [Tile.DEEP_WATER]: '#3a9fd6',
  [Tile.SNOW]: '#f2f6fb',
  [Tile.ROCK]: '#a9a7a2',
  [Tile.DIRT]: '#c9a274',
  [Tile.ROAD]: '#5d6470',
  [Tile.SIDEWALK]: '#d8d4cc',
  [Tile.PLAZA]: '#e6dcc8',
  [Tile.PARK]: '#9bd872',
  [Tile.LOT]: '#b9d98f',
  [Tile.BRIDGE]: '#a8835c',
  [Tile.FARMLAND]: '#b88c55',
  [Tile.DESERT]: '#e8c98a',
};

export const VARIANTS = 4;
/** Frame name for a ground tile. Roads get lane markings from their position in the street grid. */
export const tileFrame = (tile: number, v: number, road?: string) => (road ? `road_${road}` : `t${tile}_${v}`);

function diamond(g: CanvasRenderingContext2D, ox: number, oy: number, fill: string) {
  poly(g, [[ox + HW, oy], [ox + TW, oy + HH], [ox + HW, oy + TH], [ox, oy + HH]], fill);
}

function drawTile(g: CanvasRenderingContext2D, ox: number, oy: number, tile: number, v: number) {
  const base = TILE_COLORS[tile] ?? '#ff00ff';
  const rng = new Rng(tile * 131 + v * 17 + 7);
  diamond(g, ox, oy, base);
  g.save();
  g.beginPath();
  g.moveTo(ox + HW, oy);
  g.lineTo(ox + TW, oy + HH);
  g.lineTo(ox + HW, oy + TH);
  g.lineTo(ox, oy + HH);
  g.closePath();
  g.clip();
  const speck = (n: number, light: number, size = 2) => {
    for (let i = 0; i < n; i++) {
      g.fillStyle = shade(base, (rng.next() - 0.5) * light);
      g.fillRect(ox + rng.int(0, TW), oy + rng.int(0, TH), size, size / 2 + 1);
    }
  };
  switch (tile) {
    case Tile.GRASS:
    case Tile.PARK:
    case Tile.LOT:
    case Tile.FOREST:
      speck(26, 0.25, 2);
      if (tile === Tile.PARK && v % 2 === 0) {
        for (let i = 0; i < 4; i++) {
          g.fillStyle = ['#ffd6e7', '#fff6a8', '#ffffff'][i % 3]!;
          g.fillRect(ox + rng.int(14, 50), oy + rng.int(8, 24), 2, 2);
        }
      }
      break;
    case Tile.WATER:
    case Tile.DEEP_WATER:
      for (let i = 0; i < 3; i++) {
        g.strokeStyle = 'rgba(255,255,255,0.35)';
        g.beginPath();
        const x = ox + rng.int(12, 44);
        const y = oy + rng.int(9, 23);
        g.moveTo(x, y);
        g.lineTo(x + 8, y);
        g.stroke();
      }
      break;
    case Tile.SIDEWALK:
    case Tile.PLAZA: {
      g.strokeStyle = shade(base, -0.08);
      for (let k = 1; k < 4; k++) {
        g.beginPath();
        g.moveTo(ox + HW - (k * HW) / 4, oy + (k * HH) / 4);
        g.lineTo(ox + TW - (k * HW) / 4, oy + HH + (k * HH) / 4);
        g.stroke();
        g.beginPath();
        g.moveTo(ox + HW + (k * HW) / 4, oy + (k * HH) / 4);
        g.lineTo(ox + (k * HW) / 4 - 0, oy + HH + (k * HH) / 4);
        g.stroke();
      }
      break;
    }
    case Tile.FARMLAND:
      g.strokeStyle = shade(base, -0.2);
      for (let k = 0; k < 6; k++) {
        g.beginPath();
        g.moveTo(ox + k * 11, oy + HH - k * 5.5 + 16);
        g.lineTo(ox + k * 11 + 32, oy + HH - k * 5.5 + 32);
        g.stroke();
      }
      speck(10, 0.4, 2);
      break;
    case Tile.SNOW:
    case Tile.SAND:
    case Tile.DESERT:
    case Tile.DIRT:
    case Tile.ROCK:
      speck(18, 0.18, 2);
      break;
    case Tile.BRIDGE:
      g.strokeStyle = shade(base, -0.25);
      for (let k = 1; k < 6; k++) {
        g.beginPath();
        g.moveTo(ox + (k * TW) / 6 - 8, oy + HH - 8 + (k * 3));
        g.lineTo(ox + (k * TW) / 6 + 8, oy + HH + 8 - (k * 1));
        g.stroke();
      }
      break;
    default:
      speck(8, 0.08, 2);
  }
  g.restore();
}

function drawRoad(g: CanvasRenderingContext2D, ox: number, oy: number, kind: string) {
  diamond(g, ox, oy, TILE_COLORS[Tile.ROAD]!);
  g.save();
  g.setLineDash([6, 6]);
  g.strokeStyle = '#f5e7a1';
  g.lineWidth = 1.5;
  g.beginPath();
  if (kind === 'ex') {
    // dashes on the +x edge (right → bottom)
    g.moveTo(ox + TW - 2, oy + HH + 1);
    g.lineTo(ox + HW - 2, oy + TH + 1 - 2);
  } else if (kind === 'ey') {
    g.moveTo(ox + 2, oy + HH + 1);
    g.lineTo(ox + HW + 2, oy + TH - 1);
  }
  g.stroke();
  g.restore();
  if (kind === 'cross') {
    g.fillStyle = 'rgba(255,255,255,0.18)';
    diamond(g, ox + 8, oy + 4, 'rgba(255,255,255,0.06)');
  }
}

/** Builds the ground atlas (one texture, many frames) used by per-chunk Blitters. */
export function buildGroundAtlas(scene: Phaser.Scene) {
  if (scene.textures.exists('ground')) return;
  const tiles = Object.keys(TILE_COLORS).map(Number);
  const roads = ['plain', 'ex', 'ey', 'cross'];
  const cols = 8;
  const total = tiles.length * VARIANTS + roads.length;
  const rows = Math.ceil(total / cols);
  const { c, g } = canvas(cols * (TW + 2), rows * (TH + 2));
  const frames: [string, number, number][] = [];
  let i = 0;
  const place = (name: string, draw: (ox: number, oy: number) => void) => {
    const ox = (i % cols) * (TW + 2);
    const oy = Math.floor(i / cols) * (TH + 2);
    draw(ox, oy);
    frames.push([name, ox, oy]);
    i++;
  };
  for (const t of tiles) for (let v = 0; v < VARIANTS; v++) place(tileFrame(t, v), (ox, oy) => drawTile(g, ox, oy, t, v));
  for (const r of roads) place(`road_${r}`, (ox, oy) => drawRoad(g, ox, oy, r));
  const tex = scene.textures.addCanvas('ground', c)!;
  for (const [name, x, y] of frames) tex.add(name, 0, x, y, TW, TH);
}

// ---------------- buildings ----------------
const ROOFS = ['#c8553d', '#8d5a3b', '#4f6d8f', '#5b7f52', '#7a5c8f', '#b0413e'];
const FLOOR_H = 16;

export interface BuildingTex {
  key: string;
  lightKey: string | null;
  /** Origin (px) of the footprint's top vertex inside the texture. */
  ox: number;
  oy: number;
}

interface Faces {
  W: number;
  H: number;
  w: number;
  d: number;
  h: number;
  ox: number;
  oy: number;
}

/** Iso prism helpers. Footprint w×d tiles, wall height h px. Returns screen points. */
function prism(f: Faces, inset = 0) {
  const { w, d, h, ox, oy } = f;
  const i = inset;
  const P = (x: number, y: number, z: number) => [ox + (x - y) * HW, oy + (x + y) * HH - z];
  return {
    top: [P(i, i, h), P(w - i, i, h), P(w - i, d - i, h), P(i, d - i, h)],
    left: [P(i, d - i, h), P(w - i, d - i, h), P(w - i, d - i, 0), P(i, d - i, 0)], // +y face (front-left)
    right: [P(w - i, i, h), P(w - i, d - i, h), P(w - i, d - i, 0), P(w - i, i, 0)], // +x face (front-right)
    P,
  };
}

function windowsOnFace(
  g: CanvasRenderingContext2D,
  lg: CanvasRenderingContext2D | null,
  P: (x: number, y: number, z: number) => number[],
  face: 'left' | 'right',
  f: Faces,
  floors: number,
  rng: Rng,
  opts: { color: string; glass?: boolean; ground?: 'door' | 'shop' | 'garage' | null; inset?: number },
) {
  const len = face === 'left' ? f.w : f.d;
  const per = Math.max(1, Math.round(len * 1.6));
  const inset = opts.inset ?? 0;
  for (let fl = 0; fl < floors; fl++) {
    const z0 = fl * FLOOR_H + 5;
    const z1 = z0 + 8;
    if (fl === 0 && opts.ground === 'shop') continue;
    for (let k = 0; k < per; k++) {
      const t0 = (k + 0.25) / per;
      const t1 = (k + 0.75) / per;
      const pt = (t: number, z: number) => (face === 'left' ? P(inset + t * (f.w - 2 * inset), f.d - inset, z) : P(f.w - inset, inset + t * (f.d - 2 * inset), z));
      const quad = [pt(t0, z1), pt(t1, z1), pt(t1, z0), pt(t0, z0)];
      poly(g, quad, opts.glass ? 'rgba(200,235,255,0.85)' : opts.color);
      if (lg && rng.chance(0.55)) poly(lg, quad, 'rgba(255,214,120,1)');
    }
  }
  if (opts.ground === 'shop') {
    const pt = (t: number, z: number) => (face === 'left' ? P(t * f.w, f.d, z) : P(f.w, t * f.d, z));
    const q = [pt(0.08, 12), pt(0.92, 12), pt(0.92, 2), pt(0.08, 2)];
    poly(g, q, 'rgba(190,230,255,0.9)');
    if (lg) poly(lg, q, 'rgba(255,224,150,1)');
  }
  if (opts.ground === 'door' || opts.ground === 'garage') {
    const pt = (t: number, z: number) => (face === 'left' ? P(t * f.w, f.d, z) : P(f.w, t * f.d, z));
    const half = opts.ground === 'garage' ? 0.2 : 0.08;
    poly(g, [pt(0.5 - half, opts.ground === 'garage' ? 12 : 11), pt(0.5 + half, opts.ground === 'garage' ? 12 : 11), pt(0.5 + half, 0), pt(0.5 - half, 0)], opts.ground === 'garage' ? '#8a8f96' : '#6b4a33');
  }
}

function awning(g: CanvasRenderingContext2D, P: (x: number, y: number, z: number) => number[], f: Faces, color: string) {
  const stripes = Math.max(3, f.w * 3);
  for (let k = 0; k < stripes; k++) {
    const t0 = k / stripes;
    const t1 = (k + 1) / stripes;
    const a = P(t0 * f.w, f.d, 15);
    const b = P(t1 * f.w, f.d, 15);
    const c = P(t1 * f.w, f.d + 0.35, 11);
    const d = P(t0 * f.w, f.d + 0.35, 11);
    poly(g, [a, b, c, d], k % 2 ? '#ffffff' : color);
  }
}

function drawGable(g: CanvasRenderingContext2D, f: Faces, roof: string, h: number) {
  const { w, d } = f;
  const P = (x: number, y: number, z: number) => [f.ox + (x - y) * HW, f.oy + (x + y) * HH - z];
  const rh = Math.min(w, d) * 12 + 6;
  const o = 0.12;
  if (w >= d) {
    // ridge along x at y = d/2
    poly(g, [P(-o, -o, h), P(w + o, -o, h), P(w + o, d / 2, h + rh), P(-o, d / 2, h + rh)], shade(roof, -0.15));
    poly(g, [P(-o, d / 2, h + rh), P(w + o, d / 2, h + rh), P(w + o, d + o, h), P(-o, d + o, h)], roof);
    poly(g, [P(w, 0, h), P(w, d / 2, h + rh - 2), P(w, d, h)], shade(roof, 0.35));
  } else {
    poly(g, [P(-o, -o, h), P(w / 2, -o, h + rh), P(w / 2, d + o, h + rh), P(-o, d + o, h)], roof);
    poly(g, [P(w / 2, -o, h + rh), P(w + o, -o, h), P(w + o, d + o, h), P(w / 2, d + o, h + rh)], shade(roof, -0.18));
    poly(g, [P(0, d, h), P(w / 2, d, h + rh - 2), P(w, d, h)], shade(roof, 0.35));
  }
}

function tree(g: CanvasRenderingContext2D, x: number, y: number, s: number, kind: 'oak' | 'pine' | 'palm' | 'snow' | 'street', rng: Rng) {
  g.fillStyle = 'rgba(0,0,0,0.18)';
  g.beginPath();
  g.ellipse(x, y, 9 * s, 4.5 * s, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#7a5434';
  g.fillRect(x - 1.5 * s, y - 12 * s, 3 * s, 12 * s);
  if (kind === 'pine' || kind === 'snow') {
    const c = kind === 'snow' ? '#5f8f7a' : '#3f8f5a';
    for (let k = 0; k < 3; k++) {
      const yy = y - 8 * s - k * 7 * s;
      poly(g, [[x, yy - 13 * s], [x + (10 - k * 2) * s, yy], [x - (10 - k * 2) * s, yy]], k % 2 ? shade(c, 0.1) : c);
      if (kind === 'snow') poly(g, [[x, yy - 13 * s], [x + 4 * s, yy - 8 * s], [x - 4 * s, yy - 8 * s]], '#f4f8ff');
    }
    return;
  }
  if (kind === 'palm') {
    g.fillRect(x - 1 * s, y - 22 * s, 2 * s, 12 * s);
    g.fillStyle = '#4fae5c';
    for (let a = 0; a < 6; a++) {
      g.beginPath();
      g.ellipse(x + Math.cos(a) * 6 * s, y - 22 * s + Math.sin(a) * 2 * s, 8 * s, 2.5 * s, a, 0, Math.PI * 2);
      g.fill();
    }
    return;
  }
  const base = kind === 'street' ? '#5fb35a' : ['#5fb35a', '#4fa64f', '#76c25e', '#e39a3c'][rng.int(0, 3)]!;
  const blobs = [
    [0, -18, 9],
    [-6, -14, 7],
    [6, -14, 7],
    [0, -24, 6],
  ];
  for (const [bx, by, r] of blobs) {
    g.fillStyle = shade(base, by! < -20 ? 0.15 : 0);
    g.beginPath();
    g.arc(x + bx! * s, y + by! * s, r! * s, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = 'rgba(255,255,255,0.18)';
  g.beginPath();
  g.arc(x - 3 * s, y - 22 * s, 3 * s, 0, Math.PI * 2);
  g.fill();
}

/** Draws (or reuses) the texture of a building type+variant+level+status. */
export function buildingTexture(scene: Phaser.Scene, type: string, variant: number, level: number, underConstruction: boolean): BuildingTex {
  const def = getBuilding(type);
  const key = `b_${type}_${variant}_${Math.min(level, 5)}_${underConstruction ? 'c' : 'a'}`;
  const w = def?.w ?? 2;
  const d = def?.d ?? 2;
  const floors = (def?.floors ?? 1) + (def && def.floors > 1 ? Math.min(level, 5) - 1 : 0);
  const h = underConstruction ? Math.max(10, floors * FLOOR_H * 0.6) : floors * FLOOR_H + 4;
  const extra = 60;
  const W = (w + d) * HW + 8;
  const Ht = (w + d) * HH + h + extra;
  const ox = d * HW + 4;
  const oy = h + extra;
  if (scene.textures.exists(key)) return { key, lightKey: scene.textures.exists(`${key}_l`) ? `${key}_l` : null, ox, oy };
  const { c, g } = canvas(W, Ht);
  const night = canvas(W, Ht);
  const lg = night.g;
  const f: Faces = { W, H: Ht, w, d, h, ox, oy };
  const rng = new Rng(variant * 977 + type.length * 31 + level);
  const palette = def?.palette ?? ['#dddddd'];
  const wall = palette[variant % palette.length]!;
  const style = def?.style ?? 'house';
  const pr = prism(f);
  // base shadow
  poly(g, [pr.P(-0.1, -0.1, 0), pr.P(w + 0.25, -0.1, 0), pr.P(w + 0.25, d + 0.25, 0), pr.P(-0.1, d + 0.25, 0)], 'rgba(0,0,0,0.12)');
  let lit = false;

  if (underConstruction) {
    poly(g, [pr.P(0, 0, 0), pr.P(w, 0, 0), pr.P(w, d, 0), pr.P(0, d, 0)], '#c9b48f');
    const p2 = prism(f, 0.15);
    poly(g, p2.left, 'rgba(210,190,150,0.65)');
    poly(g, p2.right, 'rgba(190,170,130,0.65)');
    g.strokeStyle = '#d59a2a';
    g.lineWidth = 1.5;
    for (let z = 0; z <= h; z += 8) {
      g.beginPath();
      const a = pr.P(0, d, z), b = pr.P(w, d, z), cc = pr.P(w, 0, z);
      g.moveTo(a[0]!, a[1]!);
      g.lineTo(b[0]!, b[1]!);
      g.lineTo(cc[0]!, cc[1]!);
      g.stroke();
    }
    for (const [x, y] of [[0, d], [w, d], [w, 0]]) {
      const a = pr.P(x!, y!, 0), b = pr.P(x!, y!, h);
      g.beginPath();
      g.moveTo(a[0]!, a[1]!);
      g.lineTo(b[0]!, b[1]!);
      g.stroke();
    }
    // crane
    const base = pr.P(w * 0.3, d * 0.3, 0);
    const topc = pr.P(w * 0.3, d * 0.3, h + 44);
    g.strokeStyle = '#f2b51d';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(base[0]!, base[1]!);
    g.lineTo(topc[0]!, topc[1]!);
    g.lineTo(topc[0]! + 34, topc[1]! + 4);
    g.moveTo(topc[0]! - 10, topc[1]! - 1);
    g.lineTo(topc[0]!, topc[1]!);
    g.stroke();
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(topc[0]! + 28, topc[1]! + 4);
    g.lineTo(topc[0]! + 28, topc[1]! + 22);
    g.stroke();
    scene.textures.addCanvas(key, c);
    return { key, lightKey: null, ox, oy };
  }

  const flatRoof = (roofColor: string, parapet = true) => {
    poly(g, pr.top, roofColor);
    if (parapet) {
      const p2 = prism(f, 0.12);
      poly(g, p2.top.map(([x, y]) => [x!, y! + 0.01]), shade(roofColor, -0.12));
      // AC units / details
      for (let k = 0; k < Math.min(3, w * d); k++) {
        const ax = 0.3 + rng.next() * (w - 0.8);
        const ay = 0.3 + rng.next() * (d - 0.8);
        const p3 = prism({ ...f, w: 0.35, d: 0.35, h: 4, ox: pr.P(ax, ay, h)[0]! - 0, oy: pr.P(ax, ay, h)[1]! });
        poly(g, p3.left, '#b9bec6');
        poly(g, p3.right, '#9aa1ab');
        poly(g, p3.top, '#d6dae0');
      }
    }
  };

  switch (style) {
    case 'garden':
    case 'fountain':
    case 'statue': {
      poly(g, [pr.P(0, 0, 0), pr.P(w, 0, 0), pr.P(w, d, 0), pr.P(0, d, 0)], style === 'garden' ? '#93cf6c' : '#e2d8c4');
      if (style === 'garden') {
        for (let k = 0; k < 4; k++) {
          const p = pr.P(0.5 + rng.next() * (w - 1), 0.5 + rng.next() * (d - 1), 0);
          tree(g, p[0]!, p[1]!, 0.8, 'oak', rng);
        }
      } else {
        const cx = pr.P(w / 2, d / 2, 0);
        if (style === 'fountain') {
          g.fillStyle = '#c9c3b8';
          g.beginPath();
          g.ellipse(cx[0]!, cx[1]!, w * 20, w * 10, 0, 0, Math.PI * 2);
          g.fill();
          g.fillStyle = '#6cc8ec';
          g.beginPath();
          g.ellipse(cx[0]!, cx[1]! - 2, w * 16, w * 8, 0, 0, Math.PI * 2);
          g.fill();
          g.fillStyle = '#e8e2d6';
          g.fillRect(cx[0]! - 3, cx[1]! - 20, 6, 18);
          g.fillStyle = 'rgba(220,245,255,0.9)';
          g.beginPath();
          g.ellipse(cx[0]!, cx[1]! - 22, 8, 5, 0, 0, Math.PI * 2);
          g.fill();
        } else {
          const p3 = prism({ ...f, w: 0.8, d: 0.8, h: 10, ox: cx[0]! , oy: cx[1]! - 6 });
          poly(g, p3.left, '#cfc7b8');
          poly(g, p3.right, '#b8af9f');
          poly(g, p3.top, '#e6dfd2');
          g.fillStyle = '#c9a54a';
          g.fillRect(cx[0]! - 3, cx[1]! - 44, 6, 26);
          g.beginPath();
          g.arc(cx[0]!, cx[1]! - 48, 5, 0, Math.PI * 2);
          g.fill();
        }
      }
      scene.textures.addCanvas(key, c);
      return { key, lightKey: null, ox, oy };
    }
    case 'house':
    case 'cottage':
    case 'farm': {
      const wl = style === 'farm' ? '#b8473a' : wall;
      poly(g, pr.left, shade(wl, -0.05));
      poly(g, pr.right, shade(wl, -0.22));
      windowsOnFace(g, lg, pr.P, 'left', f, floors, rng, { color: '#4d6b8a', ground: style === 'farm' ? 'garage' : 'door' });
      windowsOnFace(g, lg, pr.P, 'right', f, floors, rng, { color: '#3f5a77', ground: null });
      drawGable(g, f, style === 'farm' ? '#6b4b3a' : ROOFS[(variant + level) % ROOFS.length]!, h);
      if (style === 'house') {
        const ch = pr.P(w * 0.75, d * 0.3, h + 10);
        g.fillStyle = '#8a5a44';
        g.fillRect(ch[0]!, ch[1]! - 12, 5, 12);
      }
      lit = true;
      break;
    }
    case 'greenhouse': {
      poly(g, pr.left, 'rgba(190,235,220,0.75)', '#e8fff7');
      poly(g, pr.right, 'rgba(160,215,200,0.75)', '#e8fff7');
      drawGable(g, f, '#c9f0e4', h);
      for (let k = 0; k < 5; k++) {
        const p = pr.P(0.4 + rng.next() * (w - 0.8), d - 0.3, 3);
        g.fillStyle = '#4caf50';
        g.fillRect(p[0]! - 2, p[1]! - 6, 4, 6);
      }
      break;
    }
    case 'shop':
    case 'cafe':
    case 'market': {
      poly(g, pr.left, shade(wall, -0.02));
      poly(g, pr.right, shade(wall, -0.2));
      windowsOnFace(g, lg, pr.P, 'left', f, floors, rng, { color: '#55779a', ground: 'shop' });
      windowsOnFace(g, lg, pr.P, 'right', f, floors, rng, { color: '#45627f', ground: style === 'market' ? 'shop' : null });
      flatRoof(shade(wall, -0.3));
      awning(g, pr.P, f, ['#e04848', '#3a9b5c', '#2f7fd0', '#f08a24'][variant % 4]!);
      // sign
      const s = pr.P(w * 0.5, d, floors * FLOOR_H - 2);
      g.fillStyle = '#ffffff';
      g.fillRect(s[0]! - 10, s[1]! - 6, 20, 6);
      lg.fillStyle = 'rgba(255,240,200,1)';
      lg.fillRect(s[0]! - 10, s[1]! - 6, 20, 6);
      lit = true;
      break;
    }
    case 'industrial':
    case 'warehouse': {
      poly(g, pr.left, shade(wall, -0.03));
      poly(g, pr.right, shade(wall, -0.22));
      g.strokeStyle = 'rgba(0,0,0,0.07)';
      for (let k = 0; k < w * 6; k++) {
        const a = pr.P((k / (w * 6)) * w, d, 0), b = pr.P((k / (w * 6)) * w, d, h);
        g.beginPath();
        g.moveTo(a[0]!, a[1]!);
        g.lineTo(b[0]!, b[1]!);
        g.stroke();
      }
      windowsOnFace(g, lg, pr.P, 'left', { ...f }, 1, rng, { color: '#5b7c96', ground: 'garage' });
      windowsOnFace(g, lg, pr.P, 'right', { ...f }, 1, rng, { color: '#4d6a80', ground: null });
      if (style === 'industrial') {
        // saw-tooth roof + chimney
        poly(g, pr.top, '#8d949e');
        for (let k = 0; k < w; k++) {
          poly(g, [pr.P(k, 0, h), pr.P(k + 0.5, 0, h + 10), pr.P(k + 0.5, d, h + 10), pr.P(k, d, h)], '#a3aab4');
          poly(g, [pr.P(k + 0.5, 0, h + 10), pr.P(k + 1, 0, h), pr.P(k + 1, d, h), pr.P(k + 0.5, d, h + 10)], 'rgba(170,215,245,0.9)');
        }
        const ch = pr.P(w - 0.6, 0.6, h);
        g.fillStyle = '#b55a46';
        g.fillRect(ch[0]! - 4, ch[1]! - 46, 8, 46);
        g.fillStyle = '#f2f2f2';
        g.fillRect(ch[0]! - 4, ch[1]! - 40, 8, 4);
      } else flatRoof('#9aa3ad', false);
      lit = true;
      break;
    }
    case 'station': {
      poly(g, pr.left, shade(wall, 0));
      poly(g, pr.right, shade(wall, -0.2));
      windowsOnFace(g, lg, pr.P, 'left', f, floors, rng, { color: '#5a7d9e', ground: 'shop' });
      const o = 0.5;
      poly(g, [pr.P(-o, -o, h + 4), pr.P(w + o, -o, h + 4), pr.P(w + o, d + o, h + 4), pr.P(-o, d + o, h + 4)], '#3d7fc4');
      poly(g, [pr.P(-o, d + o, h + 4), pr.P(w + o, d + o, h + 4), pr.P(w + o, d + o, h), pr.P(-o, d + o, h)], '#2e6aa8');
      lit = true;
      break;
    }
    default: {
      // apartment, tower, office, civic, bank
      const glass = style === 'tower' || style === 'office';
      poly(g, pr.left, glass ? shade(wall, 0.05) : shade(wall, -0.02));
      poly(g, pr.right, glass ? shade(wall, -0.25) : shade(wall, -0.2));
      if (glass) {
        // vertical mullions + floor bands
        g.strokeStyle = 'rgba(255,255,255,0.35)';
        for (let fl = 1; fl < floors; fl++) {
          for (const face of ['left', 'right'] as const) {
            const a = face === 'left' ? pr.P(0, d, fl * FLOOR_H) : pr.P(w, 0, fl * FLOOR_H);
            const b = face === 'left' ? pr.P(w, d, fl * FLOOR_H) : pr.P(w, d, fl * FLOOR_H);
            g.beginPath();
            g.moveTo(a[0]!, a[1]!);
            g.lineTo(b[0]!, b[1]!);
            g.stroke();
          }
        }
      }
      const ground = style === 'civic' || style === 'bank' ? 'door' : style === 'apartment' ? 'door' : 'shop';
      windowsOnFace(g, lg, pr.P, 'left', f, floors, rng, { color: glass ? 'rgba(220,240,255,0.55)' : '#4f6f90', ground });
      windowsOnFace(g, lg, pr.P, 'right', f, floors, rng, { color: glass ? 'rgba(200,225,250,0.45)' : '#3f5c7a', ground: null });
      flatRoof(glass ? '#7f8c99' : shade(wall, -0.35));
      if (style === 'civic' || style === 'bank') {
        // columns + pediment
        for (let k = 0; k < w * 2 + 1; k++) {
          const a = pr.P((k / (w * 2)) * w, d + 0.15, 0);
          g.fillStyle = '#f4efe6';
          g.fillRect(a[0]! - 1.5, a[1]! - FLOOR_H + 2, 3, FLOOR_H - 2);
        }
        poly(g, [pr.P(0, d + 0.15, h), pr.P(w / 2, d + 0.15, h + 12), pr.P(w, d + 0.15, h)], style === 'bank' ? '#d8b75a' : '#efe8da');
        if (style === 'civic') {
          const fp = pr.P(w / 2, d / 2, h);
          g.fillStyle = '#666';
          g.fillRect(fp[0]!, fp[1]! - 30, 1.5, 30);
          g.fillStyle = '#3a8fe0';
          g.fillRect(fp[0]! + 1.5, fp[1]! - 30, 12, 7);
        }
      }
      if (style === 'tower') {
        const ap = pr.P(w / 2, d / 2, h);
        g.fillStyle = '#d0d4da';
        g.fillRect(ap[0]! - 1, ap[1]! - 20, 2, 20);
        lg.fillStyle = 'rgba(255,80,80,1)';
        lg.fillRect(ap[0]! - 2, ap[1]! - 22, 4, 3);
      }
      lit = true;
    }
  }
  scene.textures.addCanvas(key, c);
  if (lit) scene.textures.addCanvas(`${key}_l`, night.c);
  return { key, lightKey: lit ? `${key}_l` : null, ox, oy };
}

// ---------------- props (trees, lamps, benches…) ----------------
export function buildPropTextures(scene: Phaser.Scene) {
  if (scene.textures.exists('prop_oak')) return;
  const make = (key: string, w: number, h: number, draw: (g: CanvasRenderingContext2D, rng: Rng) => void) => {
    const { c, g } = canvas(w, h);
    draw(g, new Rng(key.length * 97));
    scene.textures.addCanvas(key, c);
  };
  // All props: anchor at bottom-center (w/2, h-6)
  make('prop_oak', 40, 48, (g, r) => tree(g, 20, 42, 1, 'oak', r));
  make('prop_streettree', 34, 42, (g, r) => tree(g, 17, 36, 0.8, 'street', r));
  make('prop_pine', 32, 52, (g, r) => tree(g, 16, 46, 1, 'pine', r));
  make('prop_snowpine', 32, 52, (g, r) => tree(g, 16, 46, 1, 'snow', r));
  make('prop_palm', 36, 52, (g, r) => tree(g, 18, 46, 1, 'palm', r));
  make('prop_bush', 24, 20, (g) => {
    g.fillStyle = 'rgba(0,0,0,0.15)';
    g.beginPath();
    g.ellipse(12, 14, 9, 4, 0, 0, Math.PI * 2);
    g.fill();
    for (const [x, y, rr, col] of [[8, 10, 5, '#5aa851'], [15, 10, 5, '#4f9c48'], [12, 7, 5, '#6fbe5d']] as const) {
      g.fillStyle = col;
      g.beginPath();
      g.arc(x, y, rr, 0, Math.PI * 2);
      g.fill();
    }
  });
  make('prop_hedge', 24, 20, (g) => {
    poly(g, [[2, 12], [12, 7], [22, 12], [12, 17]], '#4c9a45');
    poly(g, [[2, 12], [12, 17], [12, 11], [2, 6]], '#3f8a3a');
    poly(g, [[12, 17], [22, 12], [22, 6], [12, 11]], '#357a32');
    poly(g, [[2, 6], [12, 1], [22, 6], [12, 11]], '#5fb357');
  });
  make('prop_rock', 24, 18, (g) => {
    poly(g, [[3, 13], [9, 5], [17, 4], [22, 12], [14, 16]], '#b3b0aa');
    poly(g, [[9, 5], [17, 4], [14, 10]], '#cfccc6');
  });
  make('prop_cactus', 18, 30, (g) => {
    g.fillStyle = '#4f9a57';
    g.fillRect(7, 6, 5, 20);
    g.fillRect(2, 12, 4, 3);
    g.fillRect(2, 8, 3, 6);
    g.fillRect(12, 14, 4, 3);
    g.fillRect(13, 9, 3, 7);
  });
  make('prop_flowers', 20, 14, (g, r) => {
    for (let k = 0; k < 7; k++) {
      g.fillStyle = ['#ff7aa8', '#ffd84a', '#ffffff', '#b58cff'][k % 4]!;
      g.fillRect(3 + r.int(0, 13), 3 + r.int(0, 7), 2, 2);
    }
  });
  make('prop_lamp', 12, 40, (g) => {
    g.fillStyle = '#3d4450';
    g.fillRect(5, 6, 2, 30);
    g.fillRect(3, 34, 6, 2);
    g.fillStyle = '#fff3c4';
    g.fillRect(3, 3, 6, 4);
  });
  make('prop_lamp_glow', 48, 48, (g) => {
    const grad = g.createRadialGradient(24, 24, 1, 24, 24, 24);
    grad.addColorStop(0, 'rgba(255,226,150,0.95)');
    grad.addColorStop(1, 'rgba(255,200,120,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 48, 48);
  });
  make('prop_bench', 22, 14, (g) => {
    poly(g, [[2, 8], [12, 3], [20, 7], [10, 12]], '#a36b3f');
    g.fillStyle = '#3d4450';
    g.fillRect(3, 8, 1, 4);
    g.fillRect(18, 7, 1, 4);
  });
  make('prop_fountain', 40, 30, (g) => {
    g.fillStyle = '#c9c3b8';
    g.beginPath();
    g.ellipse(20, 20, 17, 8.5, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#6cc8ec';
    g.beginPath();
    g.ellipse(20, 19, 14, 6.5, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(225,248,255,0.95)';
    g.fillRect(19, 4, 2, 14);
  });
  // tap marker & selection
  make('ui_select', 64, 32, (g) => {
    g.strokeStyle = 'rgba(255,255,255,0.95)';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(32, 1);
    g.lineTo(63, 16);
    g.lineTo(32, 31);
    g.lineTo(1, 16);
    g.closePath();
    g.stroke();
  });
  make('ui_pin', 20, 28, (g) => {
    g.fillStyle = '#ff5a5f';
    g.beginPath();
    g.arc(10, 9, 8, Math.PI, 0);
    g.lineTo(10, 26);
    g.closePath();
    g.fill();
    g.fillStyle = '#fff';
    g.beginPath();
    g.arc(10, 9, 3, 0, Math.PI * 2);
    g.fill();
  });
  // Vehicles: two orientations (along +x → screen right-down; along +y → screen left-down)
  const CAR_COLORS = ['#e04848', '#2f7fd0', '#f5c542', '#f4f4f6', '#3a3f4a', '#3ac0a0', '#ff8a3d'];
  CAR_COLORS.forEach((col, i) => {
    for (const axis of ['x', 'y'] as const) {
      make(`car_${i}_${axis}`, 30, 24, (g) => {
        const fx = (x: number) => (axis === 'x' ? x : 30 - x);
        const P = (pts: number[][]) => pts.map(([x, y]) => [fx(x!), y!]);
        g.fillStyle = 'rgba(0,0,0,0.2)';
        g.beginPath();
        g.ellipse(15, 17, 12, 5, 0, 0, Math.PI * 2);
        g.fill();
        poly(g, P([[3, 12], [15, 6], [27, 12], [15, 18]]), col); // roof-level body top
        poly(g, P([[3, 12], [15, 18], [15, 21], [3, 15]]), shade(col, -0.2));
        poly(g, P([[15, 18], [27, 12], [27, 15], [15, 21]]), shade(col, -0.35));
        poly(g, P([[9, 9], [16, 5.5], [22, 8.5], [15, 12]]), shade(col, 0.15));
        poly(g, P([[16, 5.5], [22, 8.5], [22, 6.5], [16, 3.5]]), 'rgba(160,210,240,0.95)');
      });
    }
  });
  for (const axis of ['x', 'y'] as const)
    make(`bus_${axis}`, 46, 34, (g) => {
      const fx = (x: number) => (axis === 'x' ? x : 46 - x);
      const P = (pts: number[][]) => pts.map(([x, y]) => [fx(x!), y!]);
      g.fillStyle = 'rgba(0,0,0,0.2)';
      g.beginPath();
      g.ellipse(23, 25, 19, 7, 0, 0, Math.PI * 2);
      g.fill();
      poly(g, P([[3, 14], [27, 2], [43, 10], [19, 22]]), '#f5c542');
      poly(g, P([[3, 14], [19, 22], [19, 30], [3, 22]]), '#d9a92e');
      poly(g, P([[19, 22], [43, 10], [43, 18], [19, 30]]), '#c4921e');
      for (let k = 0; k < 5; k++) poly(g, P([[21 + k * 4.5, 20.8 - k * 2.25], [24.5 + k * 4.5, 19 - k * 2.25], [24.5 + k * 4.5, 22 - k * 2.25], [21 + k * 4.5, 23.8 - k * 2.25]]), 'rgba(160,210,240,0.95)');
    });
}

// ---------------- characters ----------------
export const appearanceKey = (a: Appearance) => `ch_${a.skin}_${a.hair}_${a.hairColor}_${a.top}_${a.topColor}_${a.bottom}_${a.bottomColor}_${a.shoes}_${a.shoesColor}_${a.hat}_${a.hatColor}_${a.glasses}_${a.accessory}_${a.accessoryColor}`;

/** Layered 2D character drawn at 2× resolution (24×44 logical px). Used by both Phaser and the editor preview. */
export function drawCharacter(g: CanvasRenderingContext2D, a: Appearance, scale = 2, walkPhase = 0) {
  const s = scale;
  const skin = SKIN_TONES[a.skin] ?? SKIN_TONES[0]!;
  const top = CLOTH_COLORS[a.topColor] ?? '#4caf6a';
  const bottom = CLOTH_COLORS[a.bottomColor] ?? '#1f2430';
  const shoes = CLOTH_COLORS[a.shoesColor] ?? '#1f2430';
  const hair = HAIR_COLORS[a.hairColor] ?? '#2b1d14';
  const hatC = CLOTH_COLORS[a.hatColor] ?? '#1f2430';
  const R = (x: number, y: number, w: number, h: number, c: string) => {
    g.fillStyle = c;
    g.fillRect(x * s, y * s, w * s, h * s);
  };
  g.fillStyle = 'rgba(0,0,0,0.22)';
  g.beginPath();
  g.ellipse(12 * s, 42 * s, 7 * s, 2.5 * s, 0, 0, Math.PI * 2);
  g.fill();
  const step = Math.round(Math.sin(walkPhase) * 1.5);
  // legs
  const legLen = a.bottom === 'shorts' || a.bottom === 'skirt' ? 6 : 10;
  R(8, 30 + step * 0, 3, 11 - Math.max(0, step), a.bottom === 'shorts' || a.bottom === 'skirt' ? skin : bottom);
  R(13, 30, 3, 11 - Math.max(0, -step), a.bottom === 'shorts' || a.bottom === 'skirt' ? skin : bottom);
  if (a.bottom === 'shorts') {
    R(7.5, 29, 9, legLen - 1, bottom);
  } else if (a.bottom === 'skirt') {
    g.fillStyle = bottom;
    g.beginPath();
    g.moveTo(8 * s, 28 * s);
    g.lineTo(16 * s, 28 * s);
    g.lineTo(18 * s, 36 * s);
    g.lineTo(6 * s, 36 * s);
    g.closePath();
    g.fill();
  }
  R(7.5, 40 - Math.max(0, step), 4, 2, shoes);
  R(12.5, 40 - Math.max(0, -step), 4, 2, shoes);
  // torso
  const torso = a.top === 'dress' ? 14 : 12;
  R(7, 18, 10, torso, top);
  if (a.top === 'suit' || a.top === 'jacket') {
    R(11.2, 18, 1.6, 8, '#f4f4f6');
    R(11.6, 19, 0.8, 5, '#c0392b');
  }
  if (a.top === 'hoodie') R(9, 16.5, 6, 2.5, shade(top.startsWith('#') ? top : '#4caf6a', -0.15));
  // arms
  R(5, 19 - step * 0.5, 2.5, 10, top);
  R(16.5, 19 + step * 0.5, 2.5, 10, top);
  R(5, 28.5 - step * 0.5, 2.5, 2, skin);
  R(16.5, 28.5 + step * 0.5, 2.5, 2, skin);
  // head
  R(8, 7, 8, 10, skin);
  R(10, 16, 4, 2.5, skin);
  R(9.5, 11, 1.2, 1.4, '#1f2430');
  R(13.3, 11, 1.2, 1.4, '#1f2430');
  R(11, 14.2, 2, 0.6, shade(skin, -0.3));
  // hair
  switch (a.hair) {
    case 'bald':
      break;
    case 'buzz':
      R(8, 6.5, 8, 2, hair);
      break;
    case 'long':
      R(7.5, 5.5, 9, 3.5, hair);
      R(7, 7, 2, 11, hair);
      R(15, 7, 2, 11, hair);
      break;
    case 'bun':
      R(7.8, 5.8, 8.4, 3.2, hair);
      g.fillStyle = hair;
      g.beginPath();
      g.arc(12 * s, 4.5 * s, 2.6 * s, 0, Math.PI * 2);
      g.fill();
      break;
    case 'curly':
      for (let k = 0; k < 5; k++) {
        g.fillStyle = hair;
        g.beginPath();
        g.arc((8.5 + k * 1.8) * s, 6.5 * s, 1.9 * s, 0, Math.PI * 2);
        g.fill();
      }
      R(7.5, 7, 1.5, 4, hair);
      R(15, 7, 1.5, 4, hair);
      break;
    case 'mohawk':
      R(11, 3.5, 2, 5, hair);
      break;
    default:
      R(7.8, 5.8, 8.4, 3, hair);
      R(7.8, 6.5, 1.6, 4, hair);
  }
  // glasses
  if (a.glasses && a.glasses !== 'none') {
    const gc = a.glasses === 'sunglasses' ? '#1f2430' : '#3d4450';
    R(8.8, 10.4, 2.8, 2.2, gc);
    R(12.4, 10.4, 2.8, 2.2, gc);
    R(11.6, 11, 0.8, 0.6, gc);
  }
  // hat
  switch (a.hat) {
    case 'cap':
      R(7.5, 4.8, 9, 3, hatC);
      R(13, 7, 5, 1.2, hatC);
      break;
    case 'beanie':
      R(7.5, 4.2, 9, 4, hatC);
      break;
    case 'tophat':
      R(7, 7, 10, 1.3, hatC);
      R(8.5, 0.5, 7, 7, hatC);
      break;
    case 'crown':
      g.fillStyle = '#f5c542';
      g.beginPath();
      g.moveTo(8 * s, 7 * s);
      g.lineTo(8 * s, 2.5 * s);
      g.lineTo(10 * s, 5 * s);
      g.lineTo(12 * s, 1.5 * s);
      g.lineTo(14 * s, 5 * s);
      g.lineTo(16 * s, 2.5 * s);
      g.lineTo(16 * s, 7 * s);
      g.closePath();
      g.fill();
      break;
    default:
      break;
  }
  // accessory
  if (a.accessory === 'scarf' || a.accessory === 'scarf_winter') R(8, 17, 8, 2.4, CLOTH_COLORS[a.accessoryColor] ?? '#e04848');
  if (a.accessory === 'cape') {
    g.globalCompositeOperation = 'destination-over';
    R(6, 18, 12, 17, CLOTH_COLORS[a.accessoryColor] ?? '#8c6cff');
    g.globalCompositeOperation = 'source-over';
  }
  if (a.accessory === 'backpack') {
    g.globalCompositeOperation = 'destination-over';
    R(5.5, 19, 13, 9, CLOTH_COLORS[a.accessoryColor] ?? '#ff8a3d');
    g.globalCompositeOperation = 'source-over';
  }
}

/** Character sheet texture: 4 walk frames side by side (24×44 logical px each, drawn at 1×… scaled 1). */
export function characterTexture(scene: Phaser.Scene, a: Appearance): string {
  const key = appearanceKey(a);
  if (scene.textures.exists(key)) return key;
  const S = 1;
  const fw = 24 * S;
  const fh = 44 * S;
  const { c, g } = canvas(fw * 4, fh);
  for (let f = 0; f < 4; f++) {
    g.save();
    g.translate(f * fw, 0);
    drawCharacter(g, a, S, f === 0 ? 0 : f === 1 ? Math.PI / 2 : f === 2 ? 0 : -Math.PI / 2);
    g.restore();
  }
  const tex = scene.textures.addCanvas(key, c)!;
  for (let f = 0; f < 4; f++) tex.add(f, 0, f * fw, 0, fw, fh);
  return key;
}

export const NPC_LOOKS: Appearance[] = Array.from({ length: 12 }, (_, i) => {
  const r = new Rng(i * 7919 + 13);
  return {
    skin: r.int(0, SKIN_TONES.length - 1),
    hair: r.pick(['short', 'buzz', 'long', 'bun', 'curly', 'bald']),
    hairColor: r.int(0, HAIR_COLORS.length - 1),
    top: r.pick(['tshirt', 'shirt', 'hoodie', 'jacket']),
    topColor: r.int(0, CLOTH_COLORS.length - 1),
    bottom: r.pick(['jeans', 'shorts', 'skirt']),
    bottomColor: r.int(0, CLOTH_COLORS.length - 1),
    shoes: 'sneakers',
    shoesColor: r.int(0, CLOTH_COLORS.length - 1),
    hat: r.chance(0.2) ? 'cap' : 'none',
    hatColor: r.int(0, CLOTH_COLORS.length - 1),
    glasses: r.chance(0.15) ? 'round' : 'none',
    accessory: 'none',
    accessoryColor: 0,
  };
});

export function wallColor(def: BuildingDef | undefined, variant: number) {
  return def ? def.palette[variant % def.palette.length]! : '#ddd';
}
export { mix };
