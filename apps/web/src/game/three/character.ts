/**
 * Low-poly 3D characters built from the player's Appearance. Body, two legs and two arms are separate meshes
 * (shared, cached geometries) so walking can swing the limbs around hips and shoulders.
 */
import * as THREE from 'three';
import { CLOTH_COLORS, HAIR_COLORS, SKIN_TONES, type Appearance } from '@parallel/shared';
import { Builder, tone } from './geo';

const HIP = 0.2;
const SHOULDER = 0.37;
const geoCache = new Map<string, THREE.BufferGeometry>();

function cached(key: string, make: (b: Builder) => void): THREE.BufferGeometry {
  let g = geoCache.get(key);
  if (!g) {
    const b = new Builder();
    make(b);
    g = b.geometry()!;
    g.userData.cached = true;
    geoCache.set(key, g);
  }
  return g;
}

const colors = (a: Appearance) => ({
  skin: SKIN_TONES[a.skin] ?? SKIN_TONES[0]!,
  top: CLOTH_COLORS[a.topColor] ?? '#4caf6a',
  bottom: CLOTH_COLORS[a.bottomColor] ?? '#1f2430',
  shoes: CLOTH_COLORS[a.shoesColor] ?? '#1f2430',
  hair: HAIR_COLORS[a.hairColor] ?? '#2b1d14',
  hat: CLOTH_COLORS[a.hatColor] ?? '#1f2430',
  acc: CLOTH_COLORS[a.accessoryColor] ?? '#e04848',
});

/** Leg hanging down from the hip pivot (y from -HIP to 0). */
function legGeo(a: Appearance) {
  const c = colors(a);
  const bare = a.bottom === 'shorts' || a.bottom === 'skirt' || a.top === 'dress';
  return cached(`leg_${a.bottom}_${a.bottomColor}_${a.shoesColor}_${a.skin}_${a.top === 'dress'}`, (b) => {
    if (bare) {
      b.box(-0.035, -0.17, -0.035, 0.07, 0.17, 0.07, c.skin);
      if (a.bottom === 'shorts') b.box(-0.042, -0.08, -0.042, 0.084, 0.08, 0.084, c.bottom);
    } else b.box(-0.04, -0.17, -0.04, 0.08, 0.17, 0.08, c.bottom);
    b.box(-0.042, -HIP, -0.05, 0.084, 0.04, 0.11, c.shoes);
    b.box(-0.042, -HIP + 0.038, -0.05, 0.084, 0.006, 0.11, tone(c.shoes, 0.35));
  });
}

/** Arm hanging down from the shoulder pivot. */
function armGeo(a: Appearance) {
  const c = colors(a);
  return cached(`arm_${a.top}_${a.topColor}_${a.skin}`, (b) => {
    const sleeve = a.top === 'tshirt' || a.top === 'dress' ? 0.07 : 0.14;
    b.box(-0.032, -sleeve, -0.035, 0.064, sleeve, 0.07, c.top);
    if (sleeve < 0.14) b.box(-0.026, -0.14, -0.028, 0.052, 0.14 - sleeve, 0.056, c.skin);
    b.box(-0.03, -0.18, -0.03, 0.06, 0.045, 0.06, c.skin);
  });
}

/** Torso, head, hair, hat, glasses and accessories in one mesh. Origin at the feet. */
function bodyGeo(a: Appearance) {
  const c = colors(a);
  const key = `body_${a.skin}_${a.hair}_${a.hairColor}_${a.top}_${a.topColor}_${a.bottom}_${a.bottomColor}_${a.hat}_${a.hatColor}_${a.glasses}_${a.accessory}_${a.accessoryColor}`;
  return cached(key, (b) => {
    // hips & torso
    b.box(-0.09, HIP - 0.02, -0.055, 0.18, 0.06, 0.11, a.top === 'dress' ? c.top : c.bottom);
    b.box(-0.1, HIP + 0.02, -0.06, 0.2, 0.17, 0.12, c.top);
    b.box(-0.105, SHOULDER - 0.03, -0.062, 0.21, 0.04, 0.124, tone(c.top, -0.08));
    if (a.bottom === 'skirt' || a.top === 'dress') b.add('cone8', 0, HIP - 0.05, 0, 0.27, 0.22, 0.2, a.top === 'dress' ? c.top : c.bottom, Math.PI / 8);
    if (a.top === 'suit' || a.top === 'jacket') {
      b.box(-0.025, HIP + 0.06, 0.06, 0.05, 0.13, 0.006, '#f4f4f6');
      b.box(-0.01, HIP + 0.07, 0.064, 0.02, 0.1, 0.006, '#c0392b');
    }
    if (a.top === 'hoodie') b.box(-0.07, SHOULDER - 0.02, -0.085, 0.14, 0.07, 0.05, tone(c.top, -0.15));
    if (a.top === 'shirt') b.box(-0.04, SHOULDER - 0.03, 0.058, 0.08, 0.03, 0.008, '#f4f4f6');
    // neck & head (slightly big for a friendly, readable silhouette)
    b.box(-0.03, SHOULDER, -0.03, 0.06, 0.03, 0.06, tone(c.skin, -0.08));
    const hy = SHOULDER + 0.12;
    b.add('box', 0, hy, 0, 0.17, 0.17, 0.16, c.skin);
    b.add('box', 0, hy - 0.08, 0.005, 0.15, 0.02, 0.14, tone(c.skin, -0.05));
    // face
    b.box(-0.05, hy, 0.08, 0.025, 0.03, 0.004, '#1f2430');
    b.box(0.025, hy, 0.08, 0.025, 0.03, 0.004, '#1f2430');
    b.box(-0.02, hy - 0.045, 0.08, 0.04, 0.008, 0.004, tone(c.skin, -0.35));
    b.box(-0.07, hy - 0.025, 0.08, 0.02, 0.012, 0.003, tone(c.skin, -0.12));
    b.box(0.05, hy - 0.025, 0.08, 0.02, 0.012, 0.003, tone(c.skin, -0.12));
    // hair
    const top = hy + 0.085;
    switch (a.hair) {
      case 'bald':
        break;
      case 'buzz':
        b.box(-0.088, top - 0.03, -0.083, 0.176, 0.035, 0.166, c.hair);
        break;
      case 'long':
        b.box(-0.092, top - 0.045, -0.088, 0.184, 0.06, 0.176, c.hair);
        b.box(-0.095, hy - 0.12, -0.09, 0.19, 0.17, 0.06, c.hair);
        b.box(-0.096, hy - 0.06, -0.08, 0.025, 0.12, 0.12, c.hair);
        b.box(0.071, hy - 0.06, -0.08, 0.025, 0.12, 0.12, c.hair);
        break;
      case 'bun':
        b.box(-0.09, top - 0.04, -0.086, 0.18, 0.05, 0.172, c.hair);
        b.add('ico1', 0, top + 0.04, -0.04, 0.09, 0.09, 0.09, c.hair);
        break;
      case 'curly':
        for (let i = 0; i < 7; i++) {
          const ang = (i / 7) * Math.PI * 2;
          b.add('ico0', Math.cos(ang) * 0.07, top - 0.005, Math.sin(ang) * 0.065 - 0.01, 0.075, 0.07, 0.075, tone(c.hair, (i % 2) * 0.08));
        }
        b.add('ico0', 0, top + 0.02, -0.01, 0.11, 0.07, 0.11, c.hair);
        break;
      case 'mohawk':
        b.box(-0.02, top - 0.02, -0.08, 0.04, 0.08, 0.16, c.hair);
        break;
      default:
        b.box(-0.09, top - 0.04, -0.086, 0.18, 0.05, 0.172, c.hair);
        b.box(-0.09, hy - 0.01, -0.086, 0.18, 0.05, 0.06, c.hair);
        b.box(-0.09, top - 0.03, 0.06, 0.12, 0.025, 0.03, c.hair);
    }
    // glasses
    if (a.glasses && a.glasses !== 'none') {
      const g = a.glasses === 'sunglasses' ? '#15171c' : '#3d4450';
      b.box(-0.065, hy - 0.012, 0.084, 0.055, 0.04, 0.006, g);
      b.box(0.01, hy - 0.012, 0.084, 0.055, 0.04, 0.006, g);
      b.box(-0.012, hy + 0.01, 0.084, 0.024, 0.008, 0.006, g);
    }
    // hats
    switch (a.hat) {
      case 'cap':
        b.add('cap', 0, top - 0.03, 0, 0.19, 0.11, 0.18, c.hat);
        b.box(-0.07, top - 0.03, 0.06, 0.14, 0.012, 0.09, c.hat);
        break;
      case 'beanie':
        b.add('cap', 0, top - 0.04, 0, 0.2, 0.16, 0.19, c.hat);
        b.box(-0.095, top - 0.05, -0.09, 0.19, 0.03, 0.18, tone(c.hat, -0.15));
        break;
      case 'tophat':
        b.add('cyl12', 0, top - 0.02, 0, 0.26, 0.012, 0.26, c.hat);
        b.add('cyl12', 0, top + 0.07, 0, 0.16, 0.17, 0.16, c.hat);
        b.add('cyl12', 0, top + 0.01, 0, 0.165, 0.025, 0.165, '#c0392b');
        break;
      case 'crown':
        b.add('cyl8', 0, top, 0, 0.17, 0.05, 0.17, '#f5c542');
        for (let i = 0; i < 5; i++) {
          const ang = (i / 5) * Math.PI * 2;
          b.add('cone6', Math.cos(ang) * 0.07, top + 0.05, Math.sin(ang) * 0.07, 0.04, 0.06, 0.04, '#f5c542');
        }
        break;
      default:
        break;
    }
    // accessories
    if (a.accessory === 'scarf' || a.accessory === 'scarf_winter') {
      b.box(-0.075, SHOULDER - 0.01, -0.065, 0.15, 0.04, 0.13, c.acc);
      b.box(0.02, SHOULDER - 0.09, 0.06, 0.035, 0.09, 0.012, c.acc);
    }
    if (a.accessory === 'cape') b.add('box', 0, HIP + 0.04, -0.085, 0.22, 0.32, 0.012, c.acc, 0, 0.1);
    if (a.accessory === 'backpack') {
      b.box(-0.08, HIP + 0.04, -0.12, 0.16, 0.15, 0.06, c.acc);
      b.box(-0.07, HIP + 0.15, -0.125, 0.14, 0.03, 0.065, tone(c.acc, -0.2));
    }
  });
}

export interface Character {
  root: THREE.Group;
  legL: THREE.Mesh;
  legR: THREE.Mesh;
  armL: THREE.Mesh;
  armR: THREE.Mesh;
  body: THREE.Mesh;
  key: string;
}

export const appearanceKey = (a: Appearance) => `${a.skin}_${a.hair}_${a.hairColor}_${a.top}_${a.topColor}_${a.bottom}_${a.bottomColor}_${a.shoes}_${a.shoesColor}_${a.hat}_${a.hatColor}_${a.glasses}_${a.accessory}_${a.accessoryColor}`;

export function makeCharacter(a: Appearance, mat: THREE.Material, shadows = true): Character {
  const root = new THREE.Group();
  const body = new THREE.Mesh(bodyGeo(a), mat);
  const leg = legGeo(a);
  const arm = armGeo(a);
  const legL = new THREE.Mesh(leg, mat);
  const legR = new THREE.Mesh(leg, mat);
  const armL = new THREE.Mesh(arm, mat);
  const armR = new THREE.Mesh(arm, mat);
  legL.position.set(-0.05, HIP, 0);
  legR.position.set(0.05, HIP, 0);
  armL.position.set(-0.135, SHOULDER - 0.005, 0);
  armR.position.set(0.135, SHOULDER - 0.005, 0);
  for (const m of [body, legL, legR, armL, armR]) {
    m.castShadow = shadows;
    m.matrixAutoUpdate = m !== body;
    root.add(m);
  }
  body.updateMatrix();
  return { root, body, legL, legR, armL, armR, key: appearanceKey(a) };
}

/** Rebuild a character's meshes for a new look, keeping its place in the scene. */
export function restyle(ch: Character, a: Appearance) {
  const k = appearanceKey(a);
  if (k === ch.key) return;
  ch.body.geometry = bodyGeo(a);
  ch.legL.geometry = ch.legR.geometry = legGeo(a);
  ch.armL.geometry = ch.armR.geometry = armGeo(a);
  ch.key = k;
}

/** Walk cycle: phase in radians, amount 0 (idle) … 1 (walking). */
export function pose(ch: Character, phase: number, amount: number) {
  const s = Math.sin(phase) * 0.7 * amount;
  ch.legL.rotation.x = s;
  ch.legR.rotation.x = -s;
  ch.armL.rotation.x = -s * 0.8;
  ch.armR.rotation.x = s * 0.8;
  ch.armL.rotation.z = -0.06;
  ch.armR.rotation.z = 0.06;
  ch.body.position.y = Math.abs(Math.cos(phase)) * 0.012 * amount;
  ch.body.updateMatrix();
}

// ---------------------------------------------------------------- instanced crowd (ambient townsfolk)
/**
 * Ambient people (sidewalk walkers, park visitors) drawn as ONE crowd: five instanced meshes (body, head, hair,
 * legs, arms) plus one for hand-held balloons, whatever the number of people, instead of five meshes per person.
 * Models are white and take their colours from the instance colour (top, skin, hair, trousers); small dark
 * details (eyes, shoes) are darker vertex colours. Purely decorative: never a player, no names.
 */
export interface CrowdLook {
  top: THREE.Color;
  bottom: THREE.Color;
  skin: THREE.Color;
  hair: THREE.Color;
  /** Long hair (a second hair instance: a panel down the back of the head). */
  long: boolean;
}
export const crowdLook = (a: Appearance): CrowdLook => {
  const c = colors(a);
  const lin = (s: string) => new THREE.Color(s);
  return { top: lin(c.top), bottom: lin(a.top === 'dress' ? c.top : c.bottom), skin: lin(c.skin), hair: lin(a.hair === 'bald' ? c.skin : c.hair), long: a.hair === 'long' || a.hair === 'bun' };
};

/** Bright balloon colours (instance colours of the balloon mesh). */
export const BALLOON_COLORS = ['#ff4d6d', '#ffd23f', '#3ec1ff', '#7bdc65', '#c77dff', '#ff8c42'].map((c) => new THREE.Color(c));

/** How a crowd member stands this frame. */
export interface CrowdPose {
  x: number;
  y: number;
  z: number;
  heading: number;
  scale: number;
  /** Walk cycle phase (radians) and amount 0 (idle) … 1 (walking). */
  phase: number;
  walk: number;
  /** 0 standing … 1 seated (on a bench). */
  sit: number;
  /** Balloon colour index held in the right hand, or -1. */
  balloon: number;
  /** Seconds, for idle sway and balloon drift. */
  t: number;
}

const crowdGeo = (make: (b: Builder) => void) => {
  const b = new Builder();
  make(b);
  return b.geometry()!;
};
const CROWD = {
  body: () =>
    crowdGeo((b) => {
      b.box(-0.09, HIP - 0.02, -0.055, 0.18, 0.06, 0.11, '#9a9a9a');
      b.box(-0.1, HIP + 0.02, -0.06, 0.2, 0.17, 0.12, '#ffffff');
      b.box(-0.105, SHOULDER - 0.03, -0.062, 0.21, 0.04, 0.124, '#e6e6e6');
    }),
  head: () =>
    crowdGeo((b) => {
      const hy = SHOULDER + 0.12;
      b.box(-0.03, SHOULDER, -0.03, 0.06, 0.03, 0.06, '#e0e0e0');
      b.add('box', 0, hy, 0, 0.17, 0.17, 0.16, '#ffffff');
      b.box(-0.05, hy, 0.08, 0.025, 0.03, 0.004, '#202020');
      b.box(0.025, hy, 0.08, 0.025, 0.03, 0.004, '#202020');
      b.box(-0.02, hy - 0.045, 0.08, 0.04, 0.008, 0.004, '#8a6a60');
    }),
  hair: () =>
    crowdGeo((b) => {
      const top = SHOULDER + 0.12 + 0.085;
      b.box(-0.09, top - 0.04, -0.086, 0.18, 0.05, 0.172, '#ffffff');
      b.box(-0.09, SHOULDER + 0.11, -0.086, 0.18, 0.05, 0.06, '#ffffff');
    }),
  leg: () =>
    crowdGeo((b) => {
      b.box(-0.04, -0.17, -0.04, 0.08, 0.17, 0.08, '#ffffff');
      b.box(-0.042, -HIP, -0.05, 0.084, 0.04, 0.11, '#3a3a3a');
    }),
  arm: () =>
    crowdGeo((b) => {
      b.box(-0.032, -0.14, -0.035, 0.064, 0.14, 0.07, '#ffffff');
      b.box(-0.03, -0.18, -0.03, 0.06, 0.045, 0.06, '#f0d2b8');
    }),
  balloon: () =>
    crowdGeo((b) => {
      b.box(-0.004, 0, -0.004, 0.008, 0.62, 0.008, '#f4f4f4');
      b.add('cone6', 0, 0.63, 0, 0.04, 0.03, 0.04, '#ffffff', 0, Math.PI);
      b.add('ico1', 0, 0.71, 0, 0.15, 0.18, 0.15, '#ffffff');
    }),
};

const cM = new THREE.Matrix4();
const cP = new THREE.Matrix4();
const cR = new THREE.Matrix4();
const cO = new THREE.Matrix4();

export class Crowd {
  readonly group = new THREE.Group();
  private parts: Record<'body' | 'head' | 'hair' | 'leg' | 'arm' | 'balloon', THREE.InstancedMesh>;
  private list: [THREE.InstancedMesh, number][];
  private n = 0;
  private nh = 0;
  private nb = 0;
  constructor(
    mat: THREE.Material,
    readonly capacity: number,
    readonly balloonCapacity: number,
    shadows: boolean,
  ) {
    const mk = (geo: THREE.BufferGeometry, count: number) => {
      const m = new THREE.InstancedMesh(geo, mat, count);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
      m.instanceColor.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      m.castShadow = shadows;
      m.count = 0;
      this.group.add(m);
      return m;
    };
    this.parts = {
      body: mk(CROWD.body(), capacity),
      head: mk(CROWD.head(), capacity),
      hair: mk(CROWD.hair(), capacity * 2),
      leg: mk(CROWD.leg(), capacity * 2),
      arm: mk(CROWD.arm(), capacity * 2),
      balloon: mk(CROWD.balloon(), balloonCapacity),
    };
    // instances per person (hair (-1) and balloons (0) are counted as they are added)
    const P = this.parts;
    this.list = [[P.body, 1], [P.head, 1], [P.hair, -1], [P.leg, 2], [P.arm, 2], [P.balloon, 0]];
  }

  get full() {
    return this.n >= this.capacity;
  }

  /** Start a frame: everyone added after this call is drawn. */
  begin() {
    this.n = 0;
    this.nh = 0;
    this.nb = 0;
  }

  private put(m: THREE.InstancedMesh, i: number, mat: THREE.Matrix4, c: THREE.Color) {
    mat.toArray(m.instanceMatrix.array, i * 16);
    c.toArray(m.instanceColor!.array, i * 3);
  }

  /** Adds one person (allocation-free). */
  person(p: CrowdPose, look: CrowdLook) {
    if (this.n >= this.capacity) return;
    const i = this.n++;
    cM.makeRotationY(p.heading);
    cP.makeScale(p.scale, p.scale, p.scale);
    cM.multiply(cP);
    cM.setPosition(p.x, p.y, p.z);
    const sw = Math.sin(p.phase) * 0.7 * p.walk;
    const drop = 0.08 * p.sit;
    const bob = Math.abs(Math.cos(p.phase)) * 0.012 * p.walk - drop;
    // body, head and hair share the trunk transform (a little idle sway when standing still)
    const sway = (1 - p.walk) * (1 - p.sit) * Math.sin(p.t * 1.3 + p.x * 3) * 0.04;
    cR.makeRotationY(sway).setPosition(0, bob, 0);
    cO.multiplyMatrices(cM, cR);
    this.put(this.parts.body, i, cO, look.top);
    this.put(this.parts.head, i, cO, look.skin);
    this.put(this.parts.hair, this.nh++, cO, look.hair);
    if (look.long) {
      // long hair: the same cap squashed into a panel down the back of the head
      cP.makeScale(1.02, 1.6, 0.4).setPosition(0, -0.408, -0.07);
      cO.multiply(cP);
      this.put(this.parts.hair, this.nh++, cO, look.hair);
    }
    // legs swing about the hips (forward when seated), arms about the shoulders
    for (let k = 0; k < 2; k++) {
      const s = k ? -1 : 1;
      cR.makeRotationX(p.sit > 0 ? -1.1 * p.sit : s * sw).setPosition(s * 0.05, HIP - drop, 0);
      cO.multiplyMatrices(cM, cR);
      this.put(this.parts.leg, i * 2 + k, cO, look.bottom);
      const holds = k === 1 && p.balloon >= 0;
      const ax = holds ? -0.5 : p.sit > 0 ? -0.6 * p.sit : -s * sw * 0.8;
      cR.makeRotationX(ax);
      cP.makeRotationZ(s * 0.06);
      cR.multiply(cP).setPosition(s * 0.135, SHOULDER - 0.005 + bob, 0);
      cO.multiplyMatrices(cM, cR);
      this.put(this.parts.arm, i * 2 + k, cO, look.top);
      if (holds && this.nb < this.balloonCapacity) {
        // the string leaves the hand and leans back a little, drifting in the breeze
        cO.multiply(cP.makeTranslation(0, -0.18, 0));
        cR.makeRotationX(0.5 - 0.25 + Math.sin(p.t * 1.7 + p.z * 5) * 0.12);
        cO.multiply(cR);
        cR.makeRotationZ(Math.sin(p.t * 1.1 + p.x * 4) * 0.12);
        cO.multiply(cR);
        this.put(this.parts.balloon, this.nb++, cO, BALLOON_COLORS[p.balloon % BALLOON_COLORS.length]!);
      }
    }
  }

  /** A loose balloon on a string anchored at (x, y, z) — e.g. a seller's bunch. */
  balloon(x: number, y: number, z: number, tiltX: number, tiltZ: number, len: number, color: number) {
    if (this.nb >= this.balloonCapacity) return;
    cO.makeRotationZ(tiltZ);
    cO.multiply(cR.makeRotationX(tiltX));
    cO.multiply(cP.makeScale(1, len, 1));
    cO.setPosition(x, y, z);
    this.put(this.parts.balloon, this.nb++, cO, BALLOON_COLORS[color % BALLOON_COLORS.length]!);
  }

  /** Ends a frame: uploads what was added. */
  end() {
    for (let k = 0; k < this.list.length; k++) {
      const [m, per] = this.list[k]!;
      const c = per > 0 ? this.n * per : per < 0 ? this.nh : this.nb;
      m.count = c;
      m.visible = c > 0;
      if (c > 0) {
        m.instanceMatrix.needsUpdate = true;
        m.instanceColor!.needsUpdate = true;
      }
    }
  }

  dispose() {
    for (const m of Object.values(this.parts)) {
      m.geometry.dispose();
      m.dispose();
    }
  }
}
