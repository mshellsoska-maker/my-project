/**
 * Building interiors: reusable room templates per building style. Deterministic and shared by the server
 * (walkability, access, interaction checks) and the client (rendering). One room = one small grid; doors link
 * rooms (and floors through elevators). Only the room a player is in is loaded.
 *
 * Grid: x grows east (world X), y grows south (world Z). The back walls are at y = 0 (north) and x = 0 (west).
 * Doors on the front edges (x = w-1, y = d-1) are drawn as floor mats because the camera cuts those walls away.
 */
import { getBuilding, type BuildingStyle } from './catalog/buildings';

/** Who may enter a room. Checked on the server for every door. */
export type RoomAccess = 'public' | 'staff' | 'manager' | 'owner' | 'private';

export type ObjKind =
  | 'desk'
  | 'chair'
  | 'sofa'
  | 'armchair'
  | 'atm'
  | 'teller'
  | 'counter'
  | 'display'
  | 'rack'
  | 'machine'
  | 'conveyor'
  | 'panel'
  | 'table'
  | 'meeting_table'
  | 'plant'
  | 'cooler'
  | 'board'
  | 'vault'
  | 'reception'
  | 'bed'
  | 'kitchen'
  | 'tv'
  | 'rug'
  | 'car'
  | 'crate'
  | 'whiteboard'
  | 'bookshelf'
  | 'lamp'
  | 'bench'
  | 'bath'
  | 'sink'
  | 'toilet'
  | 'treadmill'
  | 'weights';

/** Actions a player can take on an object. `sit` seats the player; others open a game panel. */
export type ObjAction = 'sit' | 'work' | 'atm' | 'bank' | 'shop' | 'info' | 'storage' | 'meeting' | 'cook' | 'sleep' | 'drive';

export interface ObjDef {
  id: string;
  kind: ObjKind;
  x: number;
  y: number;
  w: number;
  d: number;
  /** Facing: 0 = south (towards the camera), 1 = east, 2 = north, 3 = west. */
  rot: 0 | 1 | 2 | 3;
  actions: ObjAction[];
  /** Decor (rugs) does not block walking. */
  walkable?: boolean;
  /** Color variant (0..7) picked per building, so the same template looks different in every building. */
  tint?: number;
  /** Furniture item a player placed here (its color and look come from the item). */
  item?: string;
}

export type DoorKind = 'door' | 'elevator' | 'stairs' | 'exit';
export interface DoorDef {
  id: string;
  x: number;
  y: number;
  kind: DoorKind;
  /** Target room id (ignored for `exit`, which leads back to the street). */
  to: string;
  toDoor: string;
  /** Elevator / stairs: the floor it leads to. */
  floor?: number;
}

export type FloorTone = 'wood' | 'tile' | 'concrete' | 'carpet' | 'marble';
export interface RoomDef {
  id: string;
  /** i18n key suffix: interior.room.<name>. */
  name: string;
  access: RoomAccess;
  w: number;
  d: number;
  floor: number;
  tone: FloorTone;
  objects: ObjDef[];
  doors: DoorDef[];
}

export interface InteriorDef {
  template: string;
  rooms: RoomDef[];
  /** Where a player appears when entering from the street. */
  entry: { room: string; door: string };
}

// ---------- helpers ----------

const SEAT: ObjAction[] = ['sit'];
const o = (id: string, kind: ObjKind, x: number, y: number, w = 1, d = 1, rot: ObjDef['rot'] = 0, actions: ObjAction[] = [], walkable?: boolean): ObjDef =>
  walkable ? { id, kind, x, y, w, d, rot, actions, walkable } : { id, kind, x, y, w, d, rot, actions };
const door = (id: string, x: number, y: number, to: string, toDoor: string, kind: DoorKind = 'door', floor?: number): DoorDef =>
  floor === undefined ? { id, x, y, kind, to, toDoor } : { id, x, y, kind, to, toDoor, floor };
const exit = (x: number, y: number): DoorDef => ({ id: 'exit', x, y, kind: 'exit', to: '', toDoor: '' });

/** A row of desks with a chair in front of each (workstations). */
function desks(prefix: string, xs: number[], y: number): ObjDef[] {
  return xs.flatMap((x, i) => [o(`${prefix}${i}`, 'desk', x, y, 2, 1, 0, ['work']), o(`${prefix}${i}c`, 'chair', x, y + 1, 1, 1, 2, SEAT)]);
}

// ---------- templates ----------

function bank(): InteriorDef {
  return {
    template: 'bank',
    entry: { room: 'hall', door: 'exit' },
    rooms: [
      {
        id: 'hall',
        name: 'bank_hall',
        access: 'public',
        w: 12,
        d: 9,
        floor: 1,
        tone: 'marble',
        objects: [
          o('teller', 'teller', 2, 2, 4, 1, 0, ['bank']),
          o('atm1', 'atm', 0, 4, 1, 1, 1, ['atm']),
          o('atm2', 'atm', 0, 6, 1, 1, 1, ['atm']),
          o('sofa', 'sofa', 8, 5, 2, 1, 0, SEAT),
          o('arm', 'armchair', 10, 5, 1, 1, 0, SEAT),
          o('rug', 'rug', 7, 6, 4, 2, 0, [], true),
          o('board', 'board', 7, 0, 1, 1, 0, ['info']),
          o('p1', 'plant', 0, 0),
          o('p2', 'plant', 11, 0),
          o('p3', 'plant', 11, 8),
        ],
        doors: [exit(5, 8), door('office', 9, 0, 'office', 'hall')],
      },
      {
        id: 'office',
        name: 'bank_office',
        access: 'staff',
        w: 10,
        d: 8,
        floor: 1,
        tone: 'wood',
        objects: [...desks('d', [1, 4, 7], 1), ...desks('e', [1, 4], 4), o('cooler', 'cooler', 9, 3), o('shelf', 'bookshelf', 9, 5, 1, 2, 3)],
        doors: [door('hall', 6, 7, 'hall', 'office'), door('director', 0, 6, 'director', 'office'), door('vault', 8, 0, 'vault', 'office'), door('meeting', 7, 7, 'meeting', 'office')],
      },
      {
        id: 'meeting',
        name: 'meeting',
        access: 'staff',
        w: 9,
        d: 7,
        floor: 1,
        tone: 'carpet',
        objects: meetingTable(2, 3),
        doors: [door('office', 0, 2, 'office', 'meeting')],
      },
      {
        id: 'director',
        name: 'director',
        access: 'manager',
        w: 8,
        d: 7,
        floor: 1,
        tone: 'carpet',
        objects: [
          o('desk', 'desk', 3, 2, 2, 1, 0, ['work']),
          o('chair', 'armchair', 3, 1, 1, 1, 0, SEAT),
          o('g1', 'chair', 3, 4, 1, 1, 2, SEAT),
          o('g2', 'chair', 4, 4, 1, 1, 2, SEAT),
          o('shelf', 'bookshelf', 0, 0, 2, 1),
          o('p', 'plant', 0, 6),
          o('rug', 'rug', 2, 3, 4, 3, 0, [], true),
        ],
        doors: [door('office', 7, 3, 'office', 'director')],
      },
      {
        id: 'vault',
        name: 'vault',
        access: 'manager',
        w: 6,
        d: 6,
        floor: 1,
        tone: 'concrete',
        objects: [o('vault', 'vault', 2, 0, 2, 1, 0, ['info']), o('c1', 'crate', 0, 2), o('c2', 'crate', 5, 2), o('c3', 'crate', 5, 3)],
        doors: [door('office', 3, 5, 'office', 'vault')],
      },
    ],
  };
}

function meetingTable(x: number, y: number): ObjDef[] {
  const out: ObjDef[] = [o('table', 'meeting_table', x, y, 4, 2, 0, ['meeting']), o('wb', 'whiteboard', x + 1, 0, 2, 1)];
  for (let i = 0; i < 4; i++) {
    out.push(o(`n${i}`, 'chair', x + i, y - 1, 1, 1, 0, SEAT));
    out.push(o(`s${i}`, 'chair', x + i, y + 2, 1, 1, 2, SEAT));
  }
  out.push(o('plant', 'plant', x + 5, 0));
  return out;
}

function office(tower: boolean): InteriorDef {
  return {
    template: tower ? 'tower' : 'office',
    entry: { room: 'reception', door: 'exit' },
    rooms: [
      {
        id: 'reception',
        name: 'reception',
        access: 'public',
        w: 12,
        d: 9,
        floor: 1,
        tone: 'marble',
        objects: [
          o('desk', 'reception', 4, 2, 3, 1, 0, ['info']),
          o('sofa', 'sofa', 8, 5, 2, 1, 0, SEAT),
          o('arm', 'armchair', 10, 5, 1, 1, 0, SEAT),
          o('rug', 'rug', 7, 6, 4, 2, 0, [], true),
          o('board', 'board', 1, 0, 1, 1, 0, ['info']),
          o('cooler', 'cooler', 0, 4),
          o('p1', 'plant', 0, 8),
          o('p2', 'plant', 11, 8),
        ],
        doors: [exit(5, 8), door('lift', 10, 0, 'open', 'lift_dn', 'elevator', 2), door('lounge', 0, 6, 'lounge', 'reception')],
      },
      {
        id: 'lounge',
        name: 'lounge',
        access: 'public',
        w: 8,
        d: 7,
        floor: 1,
        tone: 'wood',
        objects: [
          o('tv', 'tv', 2, 0, 2, 1),
          o('sofa', 'sofa', 2, 3, 2, 1, 2, SEAT),
          o('arm', 'armchair', 5, 2, 1, 1, 3, SEAT),
          o('table', 'table', 2, 2, 2, 1),
          o('cooler', 'cooler', 0, 0),
          o('p', 'plant', 7, 0),
          o('rug', 'rug', 1, 1, 5, 4, 0, [], true),
        ],
        doors: [door('reception', 7, 4, 'reception', 'lounge')],
      },
      {
        id: 'open',
        name: 'open_space',
        access: 'staff',
        w: 14,
        d: 10,
        floor: 2,
        tone: 'wood',
        objects: [
          ...desks('a', [1, 4, 7, 10], 2),
          ...desks('b', [1, 4, 7, 10], 6),
          o('wb', 'whiteboard', 4, 0, 2, 1),
          o('cooler', 'cooler', 13, 4),
          o('p1', 'plant', 0, 0),
          o('p2', 'plant', 13, 9),
        ],
        doors: [door('lift_dn', 11, 0, 'reception', 'lift', 'elevator', 1), door('lift_up', 12, 0, 'director', 'lift', 'elevator', 3), door('meeting', 0, 5, 'meeting', 'open')],
      },
      {
        id: 'meeting',
        name: 'meeting',
        access: 'staff',
        w: 9,
        d: 7,
        floor: 2,
        tone: 'carpet',
        objects: meetingTable(2, 3),
        doors: [door('open', 8, 3, 'open', 'meeting')],
      },
      {
        id: 'director',
        name: 'director',
        access: 'manager',
        w: 9,
        d: 8,
        floor: tower ? 12 : 3,
        tone: 'carpet',
        objects: [
          o('desk', 'desk', 3, 2, 3, 1, 0, ['work']),
          o('chair', 'armchair', 4, 1, 1, 1, 0, SEAT),
          o('g1', 'chair', 3, 4, 1, 1, 2, SEAT),
          o('g2', 'chair', 5, 4, 1, 1, 2, SEAT),
          o('shelf', 'bookshelf', 0, 2, 1, 2, 1),
          o('sofa', 'sofa', 6, 6, 2, 1, 2, SEAT),
          o('p', 'plant', 8, 0),
          o('rug', 'rug', 2, 3, 5, 3, 0, [], true),
        ],
        doors: [door('lift', 1, 0, 'open', 'lift_up', 'elevator', 2)],
      },
    ],
  };
}

function shop(kind: 'shop' | 'market' | 'cafe'): InteriorDef {
  const floor: RoomDef =
    kind === 'cafe'
      ? {
          id: 'floor',
          name: 'cafe_hall',
          access: 'public',
          w: 10,
          d: 8,
          floor: 1,
          tone: 'wood',
          objects: [
            o('counter', 'counter', 1, 1, 3, 1, 0, ['shop']),
            o('menu', 'board', 5, 0, 1, 1, 0, ['shop']),
            ...[
              [5, 3],
              [8, 3],
              [5, 6],
              [2, 5],
            ].flatMap(([x, y], i) => [o(`t${i}`, 'table', x!, y!), o(`t${i}a`, 'chair', x! - 1, y!, 1, 1, 1, SEAT), o(`t${i}b`, 'chair', x! + 1, y!, 1, 1, 3, SEAT)]),
            o('p1', 'plant', 9, 0),
            o('p2', 'plant', 0, 7),
          ],
          doors: [exit(7, 7), door('back', 0, 3, 'storage', 'floor')],
        }
      : {
          id: 'floor',
          name: kind === 'market' ? 'market_hall' : 'sales_floor',
          access: 'public',
          w: 10,
          d: 8,
          floor: 1,
          tone: 'tile',
          objects: [
            o('d1', 'display', 1, 0, 2, 1, 0, ['shop']),
            o('d2', 'display', 4, 0, 2, 1, 0, ['shop']),
            o('d3', 'display', 7, 0, 2, 1, 0, ['shop']),
            o('i1', 'display', 2, 3, 2, 1, 0, ['shop']),
            o('i2', 'display', 5, 3, 2, 1, 0, ['shop']),
            o('till', 'counter', 7, 5, 2, 1, 0, ['shop']),
            o('p1', 'plant', 9, 0),
            o('p2', 'plant', 0, 7),
          ],
          doors: [exit(4, 7), door('back', 0, 2, 'storage', 'floor')],
        };
  return {
    template: kind,
    entry: { room: 'floor', door: 'exit' },
    rooms: [
      floor,
      {
        id: 'storage',
        name: kind === 'cafe' ? 'kitchen' : 'storage',
        access: 'staff',
        w: 8,
        d: 7,
        floor: 1,
        tone: kind === 'cafe' ? 'tile' : 'concrete',
        objects:
          kind === 'cafe'
            ? [o('k1', 'kitchen', 0, 0, 3, 1, 0, ['work', 'cook']), o('k2', 'kitchen', 4, 0, 3, 1, 0, ['work', 'cook']), o('rack', 'rack', 0, 3, 1, 2, 1, ['storage']), o('crate', 'crate', 7, 6)]
            : [o('r1', 'rack', 0, 0, 2, 1, 0, ['storage']), o('r2', 'rack', 3, 0, 2, 1, 0, ['storage']), o('r3', 'rack', 0, 3, 1, 2, 1, ['storage']), o('desk', 'desk', 4, 3, 2, 1, 0, ['work']), o('dc', 'chair', 4, 4, 1, 1, 2, SEAT), o('c1', 'crate', 7, 0), o('c2', 'crate', 7, 1)],
        doors: [door('floor', 7, 3, 'floor', 'back'), door('office', 6, 6, 'office', 'storage')],
      },
      {
        id: 'office',
        name: 'manager_office',
        access: 'manager',
        w: 6,
        d: 6,
        floor: 1,
        tone: 'carpet',
        objects: [o('desk', 'desk', 2, 1, 2, 1, 0, ['work']), o('chair', 'armchair', 2, 2, 1, 1, 2, SEAT), o('shelf', 'bookshelf', 0, 0, 1, 2, 1), o('p', 'plant', 5, 0)],
        doors: [door('storage', 3, 0, 'storage', 'office')],
      },
    ],
  };
}

function industrial(kind: 'industrial' | 'warehouse' | 'farm'): InteriorDef {
  return {
    template: kind,
    entry: { room: 'lobby', door: 'exit' },
    rooms: [
      {
        id: 'lobby',
        name: 'lobby',
        access: 'public',
        w: 8,
        d: 7,
        floor: 1,
        tone: 'tile',
        objects: [o('desk', 'reception', 2, 2, 3, 1, 0, ['info']), o('board', 'board', 0, 3, 1, 1, 1, ['info']), o('bench', 'bench', 5, 5, 2, 1, 0, SEAT), o('p', 'plant', 7, 0), o('cooler', 'cooler', 0, 0)],
        doors: [exit(3, 6), door('hall', 6, 0, 'hall', 'lobby')],
      },
      {
        id: 'hall',
        name: kind === 'warehouse' ? 'loading_hall' : kind === 'farm' ? 'farm_hall' : 'production',
        access: 'staff',
        w: 14,
        d: 10,
        floor: 1,
        tone: 'concrete',
        objects: [
          o('m1', 'machine', 2, 1, 2, 2, 0, ['work']),
          o('m2', 'machine', 6, 1, 2, 2, 0, ['work']),
          o('m3', 'machine', 10, 1, 2, 2, 0, ['work']),
          o('belt', 'conveyor', 2, 5, 10, 1, 1),
          o('panel', 'panel', 12, 7, 1, 1, 0, ['work']),
          o('c1', 'crate', 0, 8),
          o('c2', 'crate', 1, 8),
          o('c3', 'crate', 0, 7),
        ],
        doors: [door('lobby', 6, 9, 'lobby', 'hall'), door('store', 0, 3, 'store', 'hall'), door('control', 13, 0, 'control', 'hall')],
      },
      {
        id: 'store',
        name: 'warehouse',
        access: 'staff',
        w: 12,
        d: 9,
        floor: 1,
        tone: 'concrete',
        objects: [
          o('r1', 'rack', 1, 0, 3, 1, 0, ['storage']),
          o('r2', 'rack', 5, 0, 3, 1, 0, ['storage']),
          o('r3', 'rack', 1, 3, 3, 1, 0, ['storage']),
          o('r4', 'rack', 5, 3, 3, 1, 0, ['storage']),
          o('r5', 'rack', 1, 6, 3, 1, 0, ['storage']),
          o('fork', 'car', 9, 5, 1, 2, 0, []),
          o('c1', 'crate', 10, 0),
          o('c2', 'crate', 11, 0),
        ],
        doors: [door('hall', 11, 4, 'hall', 'store')],
      },
      {
        id: 'control',
        name: 'control_room',
        access: 'manager',
        w: 7,
        d: 6,
        floor: 2,
        tone: 'carpet',
        objects: [o('pa', 'panel', 1, 0, 2, 1, 0, ['work']), o('pb', 'panel', 4, 0, 2, 1, 0, ['work']), o('ca', 'chair', 1, 1, 1, 1, 2, SEAT), o('cb', 'chair', 4, 1, 1, 1, 2, SEAT), o('desk', 'desk', 2, 3, 2, 1, 0, ['work']), o('p', 'plant', 6, 5)],
        doors: [door('hall', 0, 5, 'hall', 'control')],
      },
    ],
  };
}

function civic(station: boolean): InteriorDef {
  return {
    template: station ? 'station' : 'civic',
    entry: { room: 'hall', door: 'exit' },
    rooms: [
      {
        id: 'hall',
        name: station ? 'station_hall' : 'civic_hall',
        access: 'public',
        w: 12,
        d: 9,
        floor: 1,
        tone: 'marble',
        objects: [
          o('desk', 'reception', 4, 1, 4, 1, 0, ['info']),
          o('b1', 'bench', 2, 4, 3, 1, 0, SEAT),
          o('b2', 'bench', 7, 4, 3, 1, 0, SEAT),
          o('b3', 'bench', 2, 6, 3, 1, 0, SEAT),
          o('b4', 'bench', 7, 6, 3, 1, 0, SEAT),
          o('board', 'board', 0, 3, 1, 1, 1, ['info']),
          o('p1', 'plant', 0, 0),
          o('p2', 'plant', 11, 0),
        ],
        doors: [exit(6, 8), door('office', 11, 2, 'office', 'hall')],
      },
      {
        id: 'office',
        name: 'office',
        access: 'staff',
        w: 9,
        d: 7,
        floor: 1,
        tone: 'wood',
        objects: [...desks('d', [1, 4], 1), ...desks('e', [1, 4], 4), o('shelf', 'bookshelf', 8, 0, 1, 2, 3), o('p', 'plant', 8, 6)],
        doors: [door('hall', 0, 3, 'hall', 'office')],
      },
    ],
  };
}

function home(garage: boolean): InteriorDef {
  const rooms: RoomDef[] = [
    {
      id: 'living',
      name: 'living_room',
      access: 'private',
      w: 9,
      d: 8,
      floor: 1,
      tone: 'wood',
      objects: [
        o('tv', 'tv', 3, 0, 2, 1),
        o('sofa', 'sofa', 3, 3, 2, 1, 2, SEAT),
        o('arm', 'armchair', 6, 2, 1, 1, 3, SEAT),
        o('rug', 'rug', 2, 1, 5, 4, 0, [], true),
        o('shelf', 'bookshelf', 0, 0, 1, 2, 1),
        o('lamp', 'lamp', 8, 0),
        o('p', 'plant', 0, 7),
      ],
      doors: [
        exit(4, 7),
        door('kitchen', 0, 4, 'kitchen', 'living'),
        door('bathroom', 0, 2, 'bathroom', 'living'),
        // a house has its bedrooms upstairs; a flat has everything on one floor
        garage ? door('bedroom', 7, 0, 'bedroom', 'living', 'stairs', 2) : door('bedroom', 7, 0, 'bedroom', 'living'),
        ...(garage ? [door('garage', 8, 5, 'garage', 'living')] : []),
      ],
    },
    {
      id: 'kitchen',
      name: 'kitchen',
      access: 'private',
      w: 7,
      d: 6,
      floor: 1,
      tone: 'tile',
      objects: [o('k', 'kitchen', 0, 0, 3, 1, 0, ['cook']), o('table', 'table', 3, 3, 2, 1), o('c1', 'chair', 3, 2, 1, 1, 0, SEAT), o('c2', 'chair', 4, 4, 1, 1, 2, SEAT), o('p', 'plant', 6, 0)],
      doors: [door('living', 6, 3, 'living', 'kitchen')],
    },
    {
      id: 'bedroom',
      name: 'bedroom',
      access: 'private',
      w: 7,
      d: 6,
      floor: 1,
      tone: 'carpet',
      objects: [o('bed', 'bed', 1, 1, 2, 2, 0, ['sleep']), o('ward', 'rack', 5, 0, 2, 1, 0, ['storage']), o('lamp', 'lamp', 0, 0), o('rug', 'rug', 1, 3, 3, 2, 0, [], true)],
      doors: garage
        ? [door('living', 3, 0, 'living', 'bedroom', 'stairs', 1), door('kids', 0, 4, 'kids', 'bedroom'), door('bath_up', 6, 3, 'bath_up', 'bedroom')]
        : [door('living', 3, 5, 'living', 'bedroom')],
      ...(garage ? { floor: 2 } : {}),
    },
    {
      id: 'bathroom',
      name: 'bathroom',
      access: 'private',
      w: 5,
      d: 5,
      floor: 1,
      tone: 'tile',
      objects: [o('bath', 'bath', 0, 0, 2, 1), o('sink', 'sink', 3, 0), o('wc', 'toilet', 0, 3, 1, 1, 1), o('p', 'plant', 4, 4)],
      doors: [door('living', 4, 2, 'living', 'bathroom')],
    },
  ];
  if (garage)
    rooms.push(
      {
        id: 'kids',
        name: 'kids_room',
        access: 'private',
        w: 6,
        d: 5,
        floor: 2,
        tone: 'carpet',
        objects: [o('bed', 'bed', 0, 0, 2, 2, 1, ['sleep']), o('desk', 'desk', 3, 0, 2, 1, 0, ['work']), o('chair', 'chair', 3, 1, 1, 1, 2, SEAT), o('toys', 'crate', 0, 4), o('rug', 'rug', 2, 2, 2, 2, 0, [], true)],
        doors: [door('bedroom', 5, 2, 'bedroom', 'kids')],
      },
      {
        id: 'bath_up',
        name: 'bathroom',
        access: 'private',
        w: 4,
        d: 4,
        floor: 2,
        tone: 'tile',
        objects: [o('shower', 'bath', 0, 0, 2, 1), o('sink', 'sink', 3, 0), o('wc', 'toilet', 0, 3, 1, 1, 1)],
        doors: [door('bedroom', 0, 2, 'bedroom', 'bath_up')],
      },
    );
  if (garage)
    rooms.push({
      id: 'garage',
      name: 'garage',
      access: 'private',
      w: 6,
      d: 7,
      floor: 1,
      tone: 'concrete',
      objects: [o('car', 'car', 2, 1, 2, 3, 0, ['drive']), o('rack', 'rack', 0, 0, 1, 2, 1, ['storage']), o('c', 'crate', 5, 0)],
      doors: [door('living', 0, 4, 'living', 'garage')],
    });
  return { template: garage ? 'house' : 'apartment', entry: { room: 'living', door: 'exit' }, rooms };
}

const BY_STYLE: Partial<Record<BuildingStyle, () => InteriorDef>> = {
  bank,
  office: () => office(false),
  tower: () => office(true),
  skyscraper: () => office(true),
  shop: () => shop('shop'),
  market: () => shop('market'),
  cafe: () => shop('cafe'),
  industrial: () => industrial('industrial'),
  warehouse: () => industrial('warehouse'),
  farm: () => industrial('farm'),
  greenhouse: () => industrial('farm'),
  civic: () => civic(false),
  station: () => civic(true),
  house: () => home(true),
  cottage: () => home(true),
  apartment: () => home(false),
};

/** Residential towers are homes even though they share the tower look with offices. */
const RESIDENTIAL_TOWER = new Set(['tower_res', 'tower_block', 'sky_residence']);

const cache = new Map<string, InteriorDef | null>();

/** Interior of a building type, or null for open-air objects (gardens, fountains, statues). */
export function interiorFor(buildingType: string): InteriorDef | null {
  if (cache.has(buildingType)) return cache.get(buildingType)!;
  const def = getBuilding(buildingType);
  let out: InteriorDef | null = null;
  if (def) {
    if (RESIDENTIAL_TOWER.has(buildingType)) out = home(false);
    else out = BY_STYLE[def.style]?.() ?? null;
  }
  cache.set(buildingType, out);
  return out;
}

export function isResidentialInterior(i: InteriorDef): boolean {
  return i.template === 'house' || i.template === 'apartment';
}

export function getRoom(i: InteriorDef, id: string): RoomDef | undefined {
  return i.rooms.find((r) => r.id === id);
}

/** Blocked-cell grid of a room (1 = blocked). Doors are always walkable. */
export function roomGrid(room: RoomDef): Uint8Array {
  const g = new Uint8Array(room.w * room.d);
  for (const ob of room.objects) {
    if (ob.walkable) continue;
    for (let y = ob.y; y < ob.y + ob.d; y++) for (let x = ob.x; x < ob.x + ob.w; x++) if (x >= 0 && y >= 0 && x < room.w && y < room.d) g[y * room.w + x] = 1;
  }
  for (const dr of room.doors) g[dr.y * room.w + dr.x] = 0;
  return g;
}

/** Chebyshev distance from a cell to an object footprint (0 = on it, 1 = adjacent). */
export function distToObject(ob: Pick<ObjDef, 'x' | 'y' | 'w' | 'd'>, x: number, y: number): number {
  const dx = x < ob.x ? ob.x - x : x >= ob.x + ob.w ? x - (ob.x + ob.w - 1) : 0;
  const dy = y < ob.y ? ob.y - y : y >= ob.y + ob.d ? y - (ob.y + ob.d - 1) : 0;
  return Math.max(dx, dy);
}

/** Free cells next to an object, nearest to (fx, fy) first: where a player stands to use it. */
export function approachCells(room: RoomDef, grid: Uint8Array, ob: ObjDef, fx: number, fy: number): [number, number][] {
  const out: [number, number][] = [];
  for (let y = ob.y - 1; y <= ob.y + ob.d; y++)
    for (let x = ob.x - 1; x <= ob.x + ob.w; x++) {
      if (x < 0 || y < 0 || x >= room.w || y >= room.d) continue;
      if (distToObject(ob, x, y) !== 1 || grid[y * room.w + x]) continue;
      // no diagonal approach: must share an edge with the footprint
      const edge = (x >= ob.x && x < ob.x + ob.w) || (y >= ob.y && y < ob.y + ob.d);
      if (edge) out.push([x, y]);
    }
  return out.sort((a, b) => Math.abs(a[0] - fx) + Math.abs(a[1] - fy) - (Math.abs(b[0] - fx) + Math.abs(b[1] - fy)));
}

/** Seat cells of a sittable object (one per footprint cell). */
export function seatCells(ob: ObjDef): [number, number][] {
  const out: [number, number][] = [];
  for (let y = ob.y; y < ob.y + ob.d; y++) for (let x = ob.x; x < ob.x + ob.w; x++) out.push([x, y]);
  return out;
}
