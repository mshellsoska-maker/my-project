/**
 * Unique interiors per building. A building's id seeds a deterministic variation of its style template: rooms are
 * mirrored, props come and go, colors and finishes change. Homes grow extra rooms with their level and expose
 * decor slots where the owner places furniture items. Renovation upgrades finishes. Server and client build the
 * same plan from the same inputs.
 */
import { getItem } from './catalog/items';
import { HOME_LEVEL_ROOMS } from './homes';
import { interiorFor, isResidentialInterior, roomGrid, type DoorDef, type FloorTone, type InteriorDef, type ObjDef, type ObjKind, type RoomDef } from './interiors';

export interface InteriorStyle {
  wall: string;
  /** Lower wall band (wainscot) and skirting. */
  wallLow: string;
  trim: string;
  accent: string;
  floor: Record<FloorTone, string>;
  /** 0 plain … 3 luxury. */
  tier: number;
}

export interface DecorSlot {
  id: string;
  room: string;
  x: number;
  y: number;
  w: number;
  d: number;
}

export interface InteriorPlan extends InteriorDef {
  seed: number;
  home: boolean;
  level: number;
  renovation: number;
  style: InteriorStyle;
  slots: DecorSlot[];
}

export interface PlanInput {
  type: string;
  seed: number;
  /** Home level 1..5 (extra rooms). Ignored for businesses. */
  level?: number;
  renovation?: number;
  /** Slot id → furniture item id. */
  decor?: Record<string, string>;
}

// ---------------------------------------------------------------- deterministic random

function mix(a: number): number {
  a = Math.imul(a ^ (a >>> 16), 0x7feb352d);
  a = Math.imul(a ^ (a >>> 15), 0x846ca68b);
  return (a ^ (a >>> 16)) >>> 0;
}
function rand(seed: number, salt: number) {
  let s = mix(seed * 2654435761 + salt * 97 + 12345);
  return () => {
    s = mix(s + 0x9e3779b9);
    return s / 4294967296;
  };
}
const pick = <T>(r: () => number, xs: readonly T[]): T => xs[Math.floor(r() * xs.length) % xs.length]!;

// ---------------------------------------------------------------- finishes

const WALLS: readonly (readonly string[])[] = [
  ['#e9e2d3', '#dfe6ea', '#efe0cf', '#e3e8dc', '#ece6f0'],
  ['#cfe3e8', '#f1d9c9', '#dcd3ef', '#d7ead5', '#f3e3b8'],
  ['#3d5a80', '#7a4e3a', '#2f5e57', '#6b4f7a', '#8a3b3b'],
  ['#1f2a36', '#f3efe6', '#23352d', '#2e2638', '#efe6d6'],
];
const ACCENTS = ['#e0626f', '#6c8ef0', '#4caf6a', '#f2b24a', '#9b6bd6', '#22b3c9', '#e88a4f', '#5b6b82'];
const WOOD = ['#b07a4a', '#9b6a3e', '#c48f5c', '#a8703a'];
const CARPET = ['#7f8fa6', '#a67f8f', '#8fa67f', '#a69a7f', '#6f7fa0'];
const TILE = ['#d9dde2', '#cfd8d3', '#e2d9cf', '#d5d9e6'];

function styleFor(seed: number, renovation: number, business: boolean): InteriorStyle {
  const r = rand(seed, 7);
  const tier = Math.max(0, Math.min(3, renovation + (business ? 0 : 0)));
  const wall = pick(r, WALLS[tier]!);
  const dark = tier === 2 || (tier === 3 && wall.startsWith('#2')) || wall.startsWith('#1');
  return {
    tier,
    wall,
    wallLow: tier >= 2 ? pick(r, ['#6b4a2f', '#4a3a2a', '#e8e2d6', '#2b2b2b']) : dark ? '#3a3a3a' : pick(r, ['#c9bfae', '#b8c4cc', '#d1c0ad', '#bfc9b8']),
    trim: tier === 3 ? '#c9a54a' : tier === 2 ? '#e8e2d6' : '#f6f3ee',
    accent: pick(r, ACCENTS),
    floor: {
      wood: tier >= 2 ? pick(r, ['#7a4b2a', '#5e3a22', '#8b5a32']) : pick(r, WOOD),
      tile: tier >= 3 ? '#ece7de' : pick(r, TILE),
      carpet: tier >= 2 ? pick(r, ['#5a2e3a', '#2e3a5a', '#3a5a40']) : pick(r, CARPET),
      concrete: tier >= 2 ? '#8f969e' : pick(r, ['#9aa0a6', '#a3a29c', '#969ca3']),
      marble: '#ece7de',
    },
  };
}

// ---------------------------------------------------------------- extra home rooms

const o = (id: string, kind: ObjKind, x: number, y: number, w = 1, d = 1, rot: ObjDef['rot'] = 0, actions: ObjDef['actions'] = [], walkable?: boolean): ObjDef =>
  walkable ? { id, kind, x, y, w, d, rot, actions, walkable } : { id, kind, x, y, w, d, rot, actions };
const back = (id: string, x: number, y: number, to: string): DoorDef => ({ id, x, y, kind: 'door', to, toDoor: 'living' });

/** Room added at a home level, and where its door sits in the living room. */
const EXTRA: Record<string, { door: [number, number]; room: RoomDef }> = {
  study: {
    door: [6, 0],
    room: {
      id: 'study',
      name: 'study',
      access: 'private',
      w: 6,
      d: 5,
      floor: 1,
      tone: 'wood',
      objects: [o('desk', 'desk', 2, 1, 2, 1, 0, ['work']), o('chair', 'chair', 2, 2, 1, 1, 2, ['sit']), o('shelf', 'bookshelf', 0, 0, 1, 2, 1), o('lamp', 'lamp', 5, 0)],
      doors: [back('living', 3, 4, 'living')],
    },
  },
  guest: {
    door: [8, 2],
    room: {
      id: 'guest',
      name: 'guest_room',
      access: 'private',
      w: 6,
      d: 6,
      floor: 1,
      tone: 'carpet',
      objects: [o('bed', 'bed', 3, 0, 2, 2, 0, ['sleep']), o('ward', 'rack', 0, 0, 1, 2, 1, ['storage']), o('lamp', 'lamp', 5, 0)],
      doors: [back('living', 0, 3, 'living')],
    },
  },
  gym: {
    door: [0, 6],
    room: {
      id: 'gym',
      name: 'gym',
      access: 'private',
      w: 6,
      d: 6,
      floor: 1,
      tone: 'concrete',
      objects: [o('run', 'treadmill', 0, 0, 1, 2, 1), o('w', 'weights', 3, 0, 2, 1), o('mat', 'rug', 2, 3, 2, 2, 0, [], true), o('p', 'plant', 5, 5)],
      doors: [back('living', 5, 3, 'living')],
    },
  },
  cinema: {
    door: [2, 0],
    room: {
      id: 'cinema',
      name: 'home_cinema',
      access: 'private',
      w: 6,
      d: 6,
      floor: 1,
      tone: 'carpet',
      objects: [o('screen', 'tv', 1, 0, 4, 1), o('s1', 'sofa', 1, 3, 2, 1, 2, ['sit']), o('s2', 'sofa', 3, 3, 2, 1, 2, ['sit']), o('lamp', 'lamp', 5, 0), o('p', 'plant', 0, 0)],
      doors: [back('living', 2, 5, 'living')],
    },
  },
};

// ---------------------------------------------------------------- reachability

/** Every door and every usable object must stay reachable from the room's first door. */
function connected(room: RoomDef, extraBlocked: { x: number; y: number; w: number; d: number }[]): boolean {
  const g = roomGrid(room);
  for (const b of extraBlocked) for (let y = b.y; y < b.y + b.d; y++) for (let x = b.x; x < b.x + b.w; x++) if (x >= 0 && y >= 0 && x < room.w && y < room.d) g[y * room.w + x] = 1;
  for (const dr of room.doors) if (g[dr.y * room.w + dr.x]) return false;
  const start = room.doors[0];
  if (!start) return true;
  const seen = new Uint8Array(room.w * room.d);
  const q = [start.y * room.w + start.x];
  seen[q[0]!] = 1;
  while (q.length) {
    const c = q.pop()!;
    const x = c % room.w;
    const y = (c - x) / room.w;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= room.w || ny >= room.d) continue;
      const k = ny * room.w + nx;
      if (seen[k] || g[k]) continue;
      seen[k] = 1;
      q.push(k);
    }
  }
  for (const dr of room.doors) if (!seen[dr.y * room.w + dr.x]) return false;
  for (const ob of room.objects) {
    if (!ob.actions.length || ob.walkable) continue;
    let ok = false;
    for (let y = ob.y - 1; y <= ob.y + ob.d && !ok; y++)
      for (let x = ob.x - 1; x <= ob.x + ob.w && !ok; x++) {
        if (x < 0 || y < 0 || x >= room.w || y >= room.d) continue;
        const inside = x >= ob.x && x < ob.x + ob.w && y >= ob.y && y < ob.y + ob.d;
        const edge = (x >= ob.x && x < ob.x + ob.w) || (y >= ob.y && y < ob.y + ob.d);
        if (!inside && edge && seen[y * room.w + x]) ok = true;
      }
    if (!ok) return false;
  }
  return true;
}

function occupied(room: RoomDef, x: number, y: number, w: number, d: number, extra: { x: number; y: number; w: number; d: number }[] = []): boolean {
  if (x < 0 || y < 0 || x + w > room.w || y + d > room.d) return true;
  const hit = (b: { x: number; y: number; w: number; d: number }) => x < b.x + b.w && b.x < x + w && y < b.y + b.d && b.y < y + d;
  if (room.objects.some(hit) || extra.some(hit)) return true;
  // keep doors and the cell in front of them clear
  for (const dr of room.doors) for (const [cx, cy] of [[dr.x, dr.y], [dr.x + (dr.x === 0 ? 1 : dr.x === room.w - 1 ? -1 : 0), dr.y + (dr.y === 0 ? 1 : dr.y === room.d - 1 ? -1 : 0)]] as const) if (cx >= x && cx < x + w && cy >= y && cy < y + d) return true;
  return false;
}

// ---------------------------------------------------------------- variation

const OPTIONAL: ReadonlySet<ObjKind> = new Set(['plant', 'lamp', 'crate', 'cooler']);

function mirror(room: RoomDef) {
  for (const ob of room.objects) {
    ob.x = room.w - ob.x - ob.w;
    if (ob.rot === 1) ob.rot = 3;
    else if (ob.rot === 3) ob.rot = 1;
  }
  for (const dr of room.doors) dr.x = room.w - 1 - dr.x;
}

/** Props that suit a room: homes get plants and lamps, storage gets crates, offices plants and coolers. */
function propsFor(room: RoomDef, home: boolean): ObjKind[] {
  if (home) return room.id === 'kitchen' ? ['plant', 'lamp'] : room.id === 'garage' ? ['crate'] : ['plant', 'lamp', 'bookshelf'];
  if (room.tone === 'concrete') return ['crate', 'crate', 'plant'];
  return ['plant', 'plant', 'lamp', 'cooler'];
}

function vary(room: RoomDef, r: () => number, home: boolean) {
  // keep anchor objects in place for rooms reached from elevators (doors on fixed walls stay readable)
  if (r() < 0.5 && !room.doors.some((d) => d.kind === 'elevator')) mirror(room);
  room.objects = room.objects.filter((ob) => !OPTIONAL.has(ob.kind) || r() > 0.3);
  const props = propsFor(room, home);
  const n = 1 + Math.floor(r() * 3);
  for (let i = 0, tries = 0; i < n && tries < 24; tries++) {
    const kind = pick(r, props);
    const w = kind === 'bookshelf' ? 1 : 1;
    const d = kind === 'bookshelf' ? 2 : 1;
    // along the back walls or in a corner
    const onNorth = r() < 0.5;
    const x = onNorth ? Math.floor(r() * room.w) : 0;
    const y = onNorth ? 0 : Math.floor(r() * room.d);
    if (occupied(room, x, y, w, d)) continue;
    const ob = o(`x${i}`, kind, x, y, w, d, onNorth ? 0 : 1);
    room.objects.push(ob);
    if (!connected(room, [])) {
      room.objects.pop();
      continue;
    }
    i++;
  }
  for (const ob of room.objects) ob.tint = Math.floor(r() * 8);
}

/** Free spots along walls where furniture can be placed; filled slots must not cut the room off. */
function slotsFor(room: RoomDef, r: () => number): DecorSlot[] {
  const out: DecorSlot[] = [];
  const sizes: [number, number][] = [
    [2, 2],
    [2, 1],
    [1, 1],
    [2, 1],
  ];
  const want = room.w * room.d >= 50 ? 4 : 3;
  for (let tries = 0; tries < 80 && out.length < want; tries++) {
    // the first spot of a room tries hard to be big enough for a bed or a rug
    const [w, d] = out.length === 0 && tries < 40 ? ([2, 2] as [number, number]) : pick(r, sizes);
    const x = Math.floor(r() * (room.w - w + 1));
    const y = Math.floor(r() * (room.d - d + 1));
    if (occupied(room, x, y, w, d, out)) continue;
    if (!connected(room, [...out, { x, y, w, d }])) continue;
    out.push({ id: `${room.id}:${out.length}`, room: room.id, x, y, w, d });
  }
  return out;
}

const FURNITURE_KIND: Record<string, { kind: ObjKind; actions: ObjDef['actions']; walkable?: boolean }> = {
  chair: { kind: 'chair', actions: ['sit'] },
  table: { kind: 'table', actions: [] },
  bed: { kind: 'bed', actions: ['sleep'] },
  sofa: { kind: 'sofa', actions: ['sit'] },
  lamp: { kind: 'lamp', actions: [] },
  plant: { kind: 'plant', actions: [] },
  bookshelf: { kind: 'bookshelf', actions: [] },
  rug: { kind: 'rug', actions: [], walkable: true },
  tv: { kind: 'tv', actions: [] },
};

/** Can this furniture item go into this slot? */
export function fitsSlot(itemId: string, slot: Pick<DecorSlot, 'w' | 'd'>): boolean {
  const f = getItem(itemId)?.furniture;
  if (!f || !FURNITURE_KIND[f.style]) return false;
  return f.w <= slot.w && f.d <= slot.d;
}

// ---------------------------------------------------------------- plan

export function planInterior(input: PlanInput): InteriorPlan | null {
  const base = interiorFor(input.type);
  if (!base) return null;
  const def: InteriorDef = JSON.parse(JSON.stringify(base));
  const home = isResidentialInterior(def);
  const level = home ? Math.max(1, Math.min(5, input.level ?? 1)) : 1;
  const renovation = Math.max(0, Math.min(3, input.renovation ?? 0));
  if (home) {
    const living = def.rooms.find((x) => x.id === 'living')!;
    for (let l = 2; l <= level; l++)
      for (const id of HOME_LEVEL_ROOMS[l - 1] ?? []) {
        const e = EXTRA[id]!;
        const room: RoomDef = JSON.parse(JSON.stringify(e.room));
        living.doors.push({ id, x: e.door[0], y: e.door[1], kind: 'door', to: id, toDoor: 'living' });
        // furniture in the way of the new door moves aside: drop small props there
        living.objects = living.objects.filter((ob) => !(e.door[0] >= ob.x && e.door[0] < ob.x + ob.w && e.door[1] >= ob.y && e.door[1] < ob.y + ob.d));
        def.rooms.push(room);
      }
  }
  const slots: DecorSlot[] = [];
  def.rooms.forEach((room, i) => {
    const r = rand(input.seed, 100 + i);
    vary(room, r, home);
    if (home) slots.push(...slotsFor(room, r));
  });
  for (const [slotId, itemId] of Object.entries(input.decor ?? {})) {
    const s = slots.find((x) => x.id === slotId);
    const f = getItem(itemId)?.furniture;
    if (!s || !f || !fitsSlot(itemId, s)) continue;
    const k = FURNITURE_KIND[f.style]!;
    const room = def.rooms.find((x) => x.id === s.room)!;
    const ob: ObjDef = { id: `decor:${slotId}`, kind: k.kind, x: s.x, y: s.y, w: f.w, d: f.d, rot: s.y === 0 ? 0 : s.x === 0 ? 1 : 2, actions: k.actions, item: itemId };
    if (k.walkable) ob.walkable = true;
    room.objects.push(ob);
  }
  return { ...def, seed: input.seed, home, level, renovation, style: styleFor(input.seed, renovation, !home), slots };
}
