/** Turns one server chunk (tiles from the deterministic generator + buildings/plots from the API) into meshes. */
import * as THREE from 'three';
import { CHUNK_SIZE, GRID_PERIOD, Tile, WORLD_SEED, type BuildingDTO, type ChunkDTO, type ChunkStatus } from '@parallel/shared';
import { STREET_KINDS, generateChunk, isNovaChunk, roadLane, type StreetKind } from '@parallel/world-generator';
import { Builder, col, hash2, tone } from './geo';
import { SNOW, bench, building, getSeason, lamp, newBatch, tree, type Batch, type Season } from './models';
import { buildMountains } from './tunnels';
import { addBlockDecor, bareFarmTiles, chunkDecorItems } from './decor';
import { decorLevel, type DecorLevel } from '../quality';
import { ROAD_NX, ROAD_NZ, ROAD_PX, ROAD_PZ, roadMarkings, sidewalkTile, signalMaterial, streetFurniture, type StreetCtx } from './street';

const SEASON_GROUND: Record<Season, Partial<Record<number, string>>> = {
  spring: { [Tile.GRASS]: '#86cf5e', [Tile.PARK]: '#92d566', [Tile.FOREST]: '#68b450', [Tile.LOT]: '#a9d47c' },
  summer: {},
  autumn: { [Tile.GRASS]: '#a6b552', [Tile.PARK]: '#b0bb56', [Tile.FOREST]: '#8f9f45', [Tile.LOT]: '#b9b866' },
  winter: { [Tile.GRASS]: SNOW, [Tile.PARK]: SNOW, [Tile.FOREST]: '#e3eaf0', [Tile.LOT]: '#e8eef3', [Tile.FARMLAND]: '#e5ecf1', [Tile.DIRT]: '#dde5ec', [Tile.SAND]: '#e6e6e0' },
};

export const TILE_COLORS: Record<number, string> = {
  [Tile.GRASS]: '#7cc35a',
  [Tile.FOREST]: '#5fae4c',
  [Tile.SAND]: '#ecd7a0',
  [Tile.WATER]: '#4fb8e0',
  [Tile.DEEP_WATER]: '#2f8fca',
  [Tile.SNOW]: '#eef4f9',
  [Tile.ROCK]: '#9a9893',
  [Tile.DIRT]: '#b98d5e',
  [Tile.ROAD]: '#4b515c',
  [Tile.SIDEWALK]: '#c3bcb0',
  [Tile.PLAZA]: '#e2d3b6',
  [Tile.PARK]: '#86cc5f',
  [Tile.LOT]: '#a7cf7c',
  [Tile.BRIDGE]: '#a8835c',
  [Tile.FARMLAND]: '#a8773f',
  [Tile.DESERT]: '#e6c789',
};

const isWater = (t: number) => t === Tile.WATER || t === Tile.DEEP_WATER;

/** Smooth value noise in [-1, 1] on a 6-tile lattice: slow colour drift so big lawns, snow fields and squares never read as one flat sheet. */
function groundNoise(x: number, z: number): number {
  const g = 6;
  const fx = x / g;
  const fz = z / g;
  const ix = Math.floor(fx);
  const iz = Math.floor(fz);
  const tx = fx - ix;
  const tz = fz - iz;
  const sx = tx * tx * (3 - 2 * tx);
  const sz = tz * tz * (3 - 2 * tz);
  const v = (a: number, b: number) => (hash2(a * 7 + 3, b * 13 + 5) % 1000) / 500 - 1;
  const top = v(ix, iz) + (v(ix + 1, iz) - v(ix, iz)) * sx;
  const bot = v(ix, iz + 1) + (v(ix + 1, iz + 1) - v(ix, iz + 1)) * sx;
  return top + (bot - top) * sz;
}
/** Tiles that get soft patches (drifts, clover, worn grass, leaves): open natural ground. */
const PATCHY = new Set<number>([Tile.GRASS, Tile.PARK, Tile.LOT, Tile.FOREST, Tile.SNOW, Tile.DIRT]);
const PATCH_COLORS: Record<Season, string[]> = {
  spring: ['#9ad870', '#78c052', '#b2dd84'],
  summer: ['#6fb54f', '#8fcf68', '#a3c56a'],
  autumn: ['#bba14e', '#b08c45', '#a7a64f', '#c4a95a'],
  winter: ['#f8fbfd', '#d5dfe9', '#e2e9f0'],
};
/** Flat upward hexagon (6 triangles) for ground patches. */
const FLAT6 = (() => {
  const g = new THREE.CircleGeometry(0.5, 6).rotateX(-Math.PI / 2).toNonIndexed();
  g.deleteAttribute('uv');
  return g;
})();
/** Park ponds freeze over in winter (ice at the water surface, drawn with the ground; the rink is decor). */
const ICE = '#d3e8f3';
export function tileHeight(t: number): number {
  switch (t) {
    case Tile.WATER:
      return -0.22;
    case Tile.DEEP_WATER:
      return -0.34;
    case Tile.ROAD:
      return 0;
    case Tile.SIDEWALK:
    case Tile.PLAZA:
      return 0.07;
    case Tile.ROCK:
      return 0.1;
    case Tile.SAND:
    case Tile.DESERT:
      return 0.02;
    default:
      return 0.035;
  }
}
export const WATER_LEVEL = -0.07;

export interface Materials {
  solid: THREE.Material;
  ground: THREE.Material;
  lit: THREE.Material;
  glass: THREE.Material;
  water: THREE.Material;
  glow: THREE.Material;
  marker: THREE.Material;
}

export interface ChunkMeta {
  key: string;
  cx: number;
  cy: number;
  status: ChunkStatus;
  group: THREE.Group;
  buildings: { dto: BuildingDTO; box: THREE.Box3 }[];
  plots: { id: number; box: THREE.Box3; marker: THREE.Object3D }[];
  roadsX: { y: number; lane: number; x0: number; x1: number }[];
  roadsY: { x: number; lane: number; y0: number; y1: number }[];
  walks: [number, number][];
  /** Bus stops: the road lane tile line (y for roads along X, x for roads along Y) and the bus's stop position. */
  stops: { axis: 'x' | 'y'; line: number; at: number }[];
  /**
   * Animated parts, animated by the world each frame: rotating parts (ferris wheels, carousels) with
   * `userData.spin = { axis, speed, phase }` (a carousel also carries its bobbing horses as an instanced child in
   * `userData.horses`), and ride trains (roller coaster) as instanced meshes with `userData.ride` (a `Ride`).
   */
  spinners: THREE.Object3D[];
}

/**
 * One mesh per spinner (solid, with its bulbs as a child mesh on the night-glow material; carousel horses as an
 * instanced child), and one instanced mesh per ride holding every car of its trains. None of them is culled.
 */
export function spinnerMeshes(B: Batch, solid: THREE.Material, lit: THREE.Material, shadows: boolean): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  for (const s of B.spinners ?? []) {
    const g = s.geo.geometry();
    if (!g) continue;
    const mesh = new THREE.Mesh(g, solid);
    mesh.castShadow = mesh.receiveShadow = shadows;
    mesh.position.set(s.x, s.y, s.z);
    mesh.rotation.order = 'YXZ';
    mesh.rotation.y = s.yaw ?? 0;
    mesh.userData.spin = { axis: s.axis, speed: s.speed, phase: (Math.abs(s.x * 1.7 + s.z * 2.3) % 6.283) };
    const lg = s.lit?.geometry();
    if (lg) mesh.add(new THREE.Mesh(lg, lit));
    const hg = s.horses?.geo.geometry();
    if (s.horses && hg) {
      const n = s.horses.at.length / 4;
      const h = new THREE.InstancedMesh(hg, solid, n);
      h.castShadow = shadows;
      h.frustumCulled = false;
      for (let i = 0; i < n; i++) h.setColorAt(i, col(s.horses.coats[i]!));
      h.userData.horses = s.horses;
      mesh.add(h);
      mesh.userData.horses = h;
    }
    out.push(mesh);
  }
  for (const r of B.rides ?? []) {
    const g = r.car.geometry();
    if (!g) continue;
    const m = new THREE.InstancedMesh(g, solid, r.trains * r.cars);
    m.castShadow = shadows;
    m.frustumCulled = false;
    m.userData.ride = r;
    out.push(m);
  }
  return out;
}

/**
 * Soft additive light pools under street lamps and in front of lit shops/doors (one quad each, with UVs for
 * the radial texture and a vertex colour for the tint).
 */
const LAMP_POOL = '#ffad55';
function glowGeometry(spots: [number, number, number, string?][]) {
  if (!spots.length) return null;
  const pos: number[] = [];
  const uv: number[] = [];
  const cl: number[] = [];
  for (const [x, z, r, tint] of spots) {
    const c = col(tint ?? LAMP_POOL);
    const y = 0.085;
    const v = [
      [x - r, y, z - r, 0, 0],
      [x - r, y, z + r, 0, 1],
      [x + r, y, z + r, 1, 1],
      [x + r, y, z - r, 1, 0],
    ];
    for (const i of [0, 1, 2, 0, 2, 3]) {
      pos.push(v[i]![0]!, v[i]![1]!, v[i]![2]!);
      uv.push(v[i]![3]!, v[i]![4]!);
      cl.push(c.r, c.g, c.b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(cl, 3));
  g.computeBoundingSphere();
  return g;
}

export function buildChunk(d: ChunkDTO, statusOf: (cx: number, cy: number) => ChunkStatus, M: Materials, opts: { shadows: boolean; decor?: DecorLevel }): ChunkMeta {
  const gen = generateChunk(WORLD_SEED, d.cx, d.cy, statusOf);
  const X0 = d.cx * CHUNK_SIZE;
  const Z0 = d.cy * CHUNK_SIZE;
  const ground = new Builder();
  const B: Batch = newBatch();
  // static, never rotated: faces turned away from the fixed camera are dropped (geo.ts); the solid
  // material casts shadows from both sides, so the shadow map still gets every silhouette
  ground.cull = B.lit.cull = B.glass.cull = B.water.cull = B.solid.cull = true;
  const meta: ChunkMeta = { key: `${d.cx}:${d.cy}`, cx: d.cx, cy: d.cy, status: d.status, group: new THREE.Group(), buildings: [], plots: [], roadsX: [], roadsY: [], walks: [], stops: [], spinners: [] };
  const tileAt = (lx: number, ly: number) => (lx < 0 || ly < 0 || lx >= CHUNK_SIZE || ly >= CHUNK_SIZE ? -1 : gen.tiles[ly * CHUNK_SIZE + lx]!);
  const occupied = new Set<number>();
  for (const b of d.buildings) for (let x = b.x; x < b.x + b.w; x++) for (let y = b.y; y < b.y + b.d; y++) occupied.add(hash2(x, y));
  const glow: [number, number, number][] = [];
  const nova = isNovaChunk(d.cx, d.cy);
  // block decoration is placed once per build; farm yards, tracks and ponds lie on bare soil
  const decorItems = chunkDecorItems(d, gen.objects, statusOf);
  const bare = bareFarmTiles(decorItems);
  const rowsX = new Set<number>();
  const colsY = new Set<number>();
  // wild land next to streets: a mountain band with tunnel portals where the roads end
  const covered = gen.status === 'developed' ? null : buildMountains(d.cx, d.cy, statusOf, B, ground, glow);

  // ---- ground: one top per tile, side walls wherever the neighbour is lower (curbs, river banks)
  // road tops are one even colour, so a run of road tiles along a row becomes a single quad
  let run: { x0: number; x1: number; z: number; h: number; c: THREE.Color } | null = null;
  const flushRun = () => {
    if (run) ground.flat(run.x0, run.z, run.x1, run.z + 1, run.h, run.c);
    run = null;
  };
  for (let ly = 0; ly < CHUNK_SIZE; ly++)
    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      const t = tileAt(lx, ly);
      if (t !== Tile.ROAD || lx === 0) flushRun();
      const x = X0 + lx;
      const z = Z0 + ly;
      const h = t === Tile.BRIDGE ? tileHeight(Tile.WATER) : tileHeight(t);
      const hv = hash2(x, z);
      const season = getSeason();
      let c = col(SEASON_GROUND[season][t] ?? TILE_COLORS[t] ?? '#ff00ff');
      const jitter = ((hv % 1000) / 1000 - 0.5) * 0.07;
      const frozen = t === Tile.WATER && season === 'winter' && nova;
      // slow drift on open ground and squares (no extra triangles)
      if (PATCHY.has(t) || t === Tile.PLAZA || t === Tile.FARMLAND) c = tone(c, groundNoise(x, z) * (season === 'winter' ? 0.035 : 0.06));
      if (t === Tile.PLAZA) c = tone(c, (x + z) % 2 === 0 ? 0.04 : -0.02);

      else if (isWater(t) || t === Tile.BRIDGE) c = col('#3d6f7e');
      else c = tone(c, jitter);
      if (t === Tile.FARMLAND && season !== 'winter' && !bare.has(hv)) {
        ground.flat(x, z, x + 1, z + 1, h, tone(c, -0.08));
        for (let k = 0; k < 3; k++) ground.box(x + 0.06, h, z + 0.1 + k * 0.32, 0.88, 0.05, 0.16, k % 2 ? tone('#8fbf4a', jitter) : tone('#a7cc5a', jitter));
      } else if (t === Tile.SIDEWALK) {
        // streets (street.ts): pavers + raised curbs toward the road
        const isRoad = (nx: number, ny: number) => tileAt(nx, ny) === Tile.ROAD;
        sidewalkTile(ground, x, z, h, (isRoad(lx + 1, ly) ? ROAD_PX : 0) | (isRoad(lx - 1, ly) ? ROAD_NX : 0) | (isRoad(lx, ly + 1) ? ROAD_PZ : 0) | (isRoad(lx, ly - 1) ? ROAD_NZ : 0), season, hv);
      } else if (t === Tile.ROAD) {
        if (run) run.x1 = x + 1;
        else run = { x0: x, x1: x + 1, z, h, c };
      } else ground.flat(x, z, x + 1, z + 1, h, c);
      // soft patches: snow drifts and shadows, clover and worn grass, fallen leaves (one hexagon, ~1 tile in 7)
      if (PATCHY.has(t) && (hv >>> 7) % 100 < 14) {
        const pc = PATCH_COLORS[season];
        const r1 = ((hv >>> 12) % 100) / 100;
        const r2 = ((hv >>> 19) % 100) / 100;
        ground.add(FLAT6, x + 0.3 + r1 * 0.4, h + 0.002, z + 0.3 + r2 * 0.4, 0.55 + r1 * 0.6, 1, 0.45 + r2 * 0.5, tone(pc[(hv >>> 3) % pc.length]!, jitter), r1 * 3);
      }
      if (t === Tile.PLAZA) ground.flat(x + 0.05, z + 0.05, x + 0.95, z + 0.95, h + 0.002, tone(c, hv % 3 === 0 ? 0.07 : hv % 3 === 1 ? 0.02 : -0.04));
      const side = tone(c, -0.22);
      const nb: [number, number, number[][]][] = [
        [lx + 1, ly, [[x + 1, 0, z + 1], [x + 1, 0, z], [x + 1, 1, z], [x + 1, 1, z + 1]]],
        [lx, ly + 1, [[x, 0, z + 1], [x + 1, 0, z + 1], [x + 1, 1, z + 1], [x, 1, z + 1]]],
        [lx - 1, ly, [[x, 0, z], [x, 0, z + 1], [x, 1, z + 1], [x, 1, z]]],
        [lx, ly - 1, [[x + 1, 0, z], [x, 0, z], [x, 1, z], [x + 1, 1, z]]],
      ];
      for (const [nx, ny, q] of nb) {
        const nt = tileAt(nx, ny);
        const nh = nt === -1 ? Math.min(h, 0) : nt === Tile.BRIDGE ? tileHeight(Tile.WATER) : tileHeight(nt);
        if (nh >= h || (t === Tile.SIDEWALK && nt === Tile.ROAD)) continue;
        ground.quad(...(q.map((p) => [p[0]!, p[1] === 0 ? nh : h, p[2]!]) as [number[], number[], number[], number[]]), side);
      }
      if (frozen) ground.flat(x, z, x + 1, z + 1, WATER_LEVEL, tone(ICE, jitter * 1.5));
      else if (isWater(t) || t === Tile.BRIDGE) B.water.flat(x, z, x + 1, z + 1, WATER_LEVEL, t === Tile.DEEP_WATER ? '#2f8fca' : '#47b0dc');
      if (t === Tile.BRIDGE) {
        ground.box(x, 0.0, z, 1, 0.06, 1, '#a8835c');
        for (let k = 0; k < 4; k++) ground.box(x + 0.02 + k * 0.25, 0.06, z, 0.21, 0.005, 1, tone('#a8835c', k % 2 ? -0.06 : 0.04));
        for (const [nx, ny, rail] of [[lx + 1, ly, 'x1'], [lx - 1, ly, 'x0'], [lx, ly + 1, 'z1'], [lx, ly - 1, 'z0']] as const) {
          if (!isWater(tileAt(nx, ny))) continue;
          if (rail === 'x1' || rail === 'x0') {
            const xx = rail === 'x1' ? x + 0.94 : x;
            B.solid.box(xx, 0.06, z, 0.06, 0.18, 1, '#7a5a3c');
          } else {
            const zz = rail === 'z1' ? z + 0.94 : z;
            B.solid.box(x, 0.06, zz, 1, 0.18, 0.06, '#7a5a3c');
          }
        }
      }
      if (t === Tile.ROAD) {
        const rl = roadLane(x, z);
        if (rl.xRoad && !rl.yRoad && !rowsX.has(z)) {
          rowsX.add(z);
          meta.roadsX.push({ y: z, lane: rl.xLane, x0: X0, x1: X0 + CHUNK_SIZE });
        }
        if (rl.yRoad && !rl.xRoad && !colsY.has(x)) {
          colsY.add(x);
          meta.roadsY.push({ x, lane: rl.yLane, y0: Z0, y1: Z0 + CHUNK_SIZE });
        }
        const mark = '#f2e6a8';
        const zebra = '#eef0f2';
        if (rl.xRoad && !rl.yRoad) {
          const nearCross = roadLane(x - 1, z).yRoad || roadLane(x + 1, z).yRoad;
          if (nearCross) for (let k = 0; k < 3; k++) ground.flat(x + 0.12, z + 0.1 + k * 0.3, x + 0.88, z + 0.24 + k * 0.3, 0.004, zebra);
          else if (rl.xLane === 0) ground.flat(x + 0.1, z + 0.96, x + 0.55, z + 1.04, 0.004, mark);
        } else if (rl.yRoad && !rl.xRoad) {
          const nearCross = roadLane(x, z - 1).xRoad || roadLane(x, z + 1).xRoad;
          if (nearCross) for (let k = 0; k < 3; k++) ground.flat(x + 0.1 + k * 0.3, z + 0.12, x + 0.24 + k * 0.3, z + 0.88, 0.004, zebra);
          else if (rl.yLane === 0) ground.flat(x + 0.96, z + 0.1, x + 1.04, z + 0.55, 0.004, mark);
        }
        roadMarkings(ground, x, z);
      } else if (t === Tile.SIDEWALK && hv % 9 === 0) meta.walks.push([x, z]);
    }
  flushRun();

  // ---- natural & street objects
  const street: StreetCtx = { B, sig: new Builder(), season: getSeason() };
  for (const o of gen.objects) {
    if (occupied.has(hash2(o.x, o.y))) continue;
    if (covered?.(o.x, o.y)) continue;
    const t = tileAt(o.x - X0, o.y - Z0);
    const y = tileHeight(t);
    const hv = hash2(o.x, o.y);
    const jx = ((hv % 100) / 100 - 0.5) * 0.3;
    const jz = (((hv >> 8) % 100) / 100 - 0.5) * 0.3;
    const px = o.x + 0.5;
    const pz = o.y + 0.5;
    if ((STREET_KINDS as readonly string[]).includes(o.kind)) {
      // street furniture (street.ts) faces the road this sidewalk tile borders
      const lx = o.x - X0;
      const ly = o.y - Z0;
      const [rx, rz] = tileAt(lx + 1, ly) === Tile.ROAD ? [1, 0] : tileAt(lx - 1, ly) === Tile.ROAD ? [-1, 0] : tileAt(lx, ly + 1) === Tile.ROAD ? [0, 1] : tileAt(lx, ly - 1) === Tile.ROAD ? [0, -1] : [0, 0];
      if (o.kind !== 'signal' && rx === 0 && rz === 0) continue;
      // lower detail tiers keep the useful pieces only
      const detail = opts.decor ?? decorLevel();
      if ((detail < 2 && (o.kind === 'newsbox' || o.kind === 'bikerack')) || (detail === 0 && o.kind === 'streetbench')) continue;
      streetFurniture(street, o.kind as StreetKind, o.x, o.y, y, rx, rz, o.v, hv);
      if (o.kind === 'busstop') meta.stops.push(rx !== 0 ? { axis: 'y', line: o.x + rx, at: o.y + 0.5 } : { axis: 'x', line: o.y + rz, at: o.x + 0.5 });
      continue;
    }
    switch (o.kind) {
      case 'lamp': {
        // face the road: lamps stand on sidewalks next to it
        const rx = tileAt(o.x - X0 + 1, o.y - Z0) === Tile.ROAD ? 0 : tileAt(o.x - X0 - 1, o.y - Z0) === Tile.ROAD ? Math.PI : tileAt(o.x - X0, o.y - Z0 + 1) === Tile.ROAD ? Math.PI / 2 : -Math.PI / 2;
        lamp(B, px, pz, y, rx);
        glow.push([px + Math.cos(rx) * 0.3, pz + Math.sin(rx) * 0.3, 1.5]);
        break;
      }
      case 'bench':
        bench(B.solid, px, pz, y, o.v === 0);
        break;
      case 'fountain':
        B.solid.add('cyl12', px, y + 0.08, pz, 1.2, 0.16, 1.2, '#d9d2c4');
        B.water.add('cyl12', px, y + 0.14, pz, 1.05, 0.04, 1.05, '#7fd3f0');
        B.solid.add('cyl8', px, y + 0.3, pz, 0.1, 0.4, 0.1, '#e8e2d6');
        B.water.add('cone8', px, y + 0.56, pz, 0.14, 0.18, 0.14, '#cfefff');
        break;
      case 'hedge':
        B.solid.box(o.x + 0.05, y, o.y + 0.3, 0.9, 0.28, 0.4, '#4f9e45');
        break;
      default:
        tree(B.solid, px + (o.kind === 'streettree' ? 0 : jx), pz + (o.kind === 'streettree' ? 0 : jz), y, o.kind, o.v, o.kind === 'flowers' ? 1 : 0.95 + ((hv >> 16) % 30) / 100);
    }
  }

  // ---- buildings
  for (const b of d.buildings) {
    const y = 0.035;
    const h = building(B, b.type, b.variant, b.level, b.status === 'construction', b.x, b.y, y);
    meta.buildings.push({ dto: b, box: new THREE.Box3(new THREE.Vector3(b.x, 0, b.y), new THREE.Vector3(b.x + b.w, y + h, b.y + b.d)) });
  }

  // ---- block decoration (fences, driveways, parked cars, terraces, containers, crops, lot fences): three/decor.ts
  addBlockDecor(d, gen.objects, statusOf, B, ground, occupied, (x, y) => tileHeight(tileAt(x - X0, y - Z0)), opts.decor ?? decorLevel(), decorItems);

  // ---- plots for sale: corner stakes + a sign; a floating marker is animated by the scene
  for (const pl of d.plots) {
    if (pl.status !== 'available') continue;
    const y = 0.04;
    for (const [sx, sz] of [[pl.x, pl.y], [pl.x + pl.w, pl.y], [pl.x, pl.y + pl.h], [pl.x + pl.w, pl.y + pl.h]]) B.solid.box(sx! - 0.03 + (sx === pl.x ? 0.1 : -0.1), y, sz! - 0.03 + (sz === pl.y ? 0.1 : -0.1), 0.06, 0.16, 0.06, '#f4f4f6');
    const sx = pl.x + pl.w - 0.35;
    const sz = pl.y + pl.h - 0.25;
    B.solid.box(sx - 0.02, y, sz - 0.02, 0.04, 0.5, 0.04, '#7a5236');
    B.solid.box(sx - 0.2, y + 0.32, sz + 0.02, 0.4, 0.22, 0.03, '#3ecf8e');
    B.solid.box(sx - 0.16, y + 0.36, sz + 0.05, 0.32, 0.03, 0.005, '#ffffff');
    B.solid.box(sx - 0.12, y + 0.42, sz + 0.05, 0.24, 0.03, 0.005, '#ffffff');
    const marker = new THREE.Mesh(MARKER, M.marker);
    marker.position.set(pl.x + pl.w / 2, 1.1, pl.y + pl.h / 2);
    marker.userData.baseY = 1.1;
    meta.group.add(marker);
    meta.plots.push({ id: pl.id, box: new THREE.Box3(new THREE.Vector3(pl.x, 0, pl.y), new THREE.Vector3(pl.x + pl.w, 1.5, pl.y + pl.h)), marker });
  }

  const add = (g: THREE.BufferGeometry | null, m: THREE.Material, cast: boolean, receive: boolean, order = 0) => {
    if (!g) return;
    const mesh = new THREE.Mesh(g, m);
    mesh.castShadow = cast && opts.shadows;
    mesh.receiveShadow = receive && opts.shadows;
    mesh.renderOrder = order;
    mesh.matrixAutoUpdate = false;
    meta.group.add(mesh);
  };
  add(ground.geometry(), M.ground, false, true);
  add(B.solid.geometry(), M.solid, true, true);
  add(B.lit.geometry(), M.lit, false, false);
  add(B.water.geometry(), M.water, false, true, 1);
  add(B.glass.geometry(), M.glass, false, false, 2);
  add(street.sig?.geometry() ?? null, signalMaterial(), false, false);
  // rotating parts are separate meshes (never culled, they turn); the world animates them (World3D.frame)
  for (const m of spinnerMeshes(B, M.solid, M.lit, opts.shadows)) {
    meta.group.add(m);
    meta.spinners.push(m);
  }
  const gg = glowGeometry([...glow, ...(B.pools ?? [])]);
  if (gg) add(gg, M.glow, false, false, 3);
  return meta;
}

const MARKER = (() => {
  const b = new Builder();
  b.add('octa', 0, 0.22, 0, 0.26, 0.4, 0.26, '#3ecf8e');
  b.add('cone8', 0, -0.06, 0, 0.12, 0.18, 0.12, '#2fae74', 0, Math.PI);
  return b.geometry()!;
})();

export const isAlongX = (y: number) => {
  const m = ((y % GRID_PERIOD) + GRID_PERIOD) % GRID_PERIOD;
  return m === 0 || m === 3;
};
