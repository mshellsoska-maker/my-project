/**
 * Interior renderer: one room of a building at a time, cut-away isometric view (back walls north and west, the
 * camera sits south-east). Everything is procedural (see ASSET_LICENSES.md). Players inside are real players.
 * Live mode: the room server (WebSocket) is the authority — it sends everyone's paths, poses, quick messages and
 * emotes; the local player's taps are shown at once and sent to the server, which validates them.
 * Without a connection the view falls back to the players the API reports (no movement shared).
 */
import * as THREE from 'three';
import { roomGrid, type Appearance, type DecorSlot, type Emote, type InteriorPlan, type ObjAction, type ObjDef, type Pose, type RoomDef, type RtMember, getItem } from '@parallel/shared';
import { Builder, col, tone } from './three/geo';
import { makeCharacter, pose, type Character } from './three/character';
import { resolveQuality } from './quality';

export interface InteriorPerson {
  publicId: string;
  name: string;
  appearance: Appearance | null;
  role: 'worker' | 'owner' | 'visitor';
  me?: boolean;
}

export interface InteriorEvents {
  /** Walked through a door into another room (`id` = the door used). */
  onDoor(to: string, door: string, id: string): void;
  /** Live mode: the local player starts walking to a cell. */
  onWalk?(x: number, y: number): void;
  /** Live mode: the local player arrived at an object and uses it. */
  onUse?(ob: ObjDef, action: ObjAction): void;
  /** Tapped another player. */
  onPerson?(id: string): void;
  onExit(): void;
  onSlot?(slot: DecorSlot): void;
  onObject?(ob: ObjDef): void;
}

const WALL_H = 2.7;
const WALL_T = 0.16;
const CHAR_SCALE = 2.1;

const TINTS = ['#e0626f', '#6c8ef0', '#4caf6a', '#f2b24a', '#9b6bd6', '#22b3c9', '#e88a4f', '#5b6b82'];
const WOODS = ['#a8703a', '#8a5a34', '#c48f5c', '#6b4a2f'];

// ------------------------------------------------------------------ object models (front faces +z)

type M = { s: Builder; l: Builder };

function merge(dst: Builder, src: Builder, m: THREE.Matrix4) {
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  const nm = new THREE.Matrix3().getNormalMatrix(m);
  for (let i = 0; i < src.pos.length; i += 3) {
    v.set(src.pos[i]!, src.pos[i + 1]!, src.pos[i + 2]!).applyMatrix4(m);
    n.set(src.nor[i]!, src.nor[i + 1]!, src.nor[i + 2]!).applyMatrix3(nm).normalize();
    dst.pos.push(v.x, v.y, v.z);
    dst.nor.push(n.x, n.y, n.z);
    dst.col.push(src.col[i]!, src.col[i + 1]!, src.col[i + 2]!);
  }
}

/** Box centered on x/z, standing on y0. */
const bx = (b: Builder, cx: number, y0: number, cz: number, sx: number, sy: number, sz: number, c: THREE.Color | string) => b.box(cx - sx / 2, y0, cz - sz / 2, sx, sy, sz, c);
const cyl = (b: Builder, cx: number, y0: number, cz: number, r: number, h: number, c: THREE.Color | string, t: 'cyl8' | 'cyl12' = 'cyl12') => b.add(t, cx, y0 + h / 2, cz, r * 2, h, r * 2, c);

function legs4(b: Builder, w: number, d: number, h: number, c: THREE.Color | string, inset = 0.08, t = 0.06) {
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) bx(b, sx * (w / 2 - inset), 0, sz * (d / 2 - inset), t, h, t, c);
}

function goods(b: Builder, w: number, y: number, z: number, seed: number, depth = 0.35) {
  let x = -w / 2 + 0.08;
  let i = 0;
  while (x < w / 2 - 0.12) {
    const gw = 0.09 + ((seed * 7 + i * 13) % 5) * 0.02;
    const gh = 0.12 + ((seed * 3 + i * 11) % 4) * 0.04;
    bx(b, x + gw / 2, y, z, gw, gh, depth * 0.7, TINTS[(seed + i * 3) % TINTS.length]!);
    x += gw + 0.03;
    i++;
  }
}

/** Builds one object in local space: footprint lw × ld centered on the origin, front towards +z. */
function model(m: M, ob: ObjDef, lw: number, ld: number, accent: string, seed: number) {
  const { s, l } = m;
  const tint = ob.item ? (getItem(ob.item)?.color ?? TINTS[ob.tint ?? 0]!) : TINTS[(ob.tint ?? seed) % TINTS.length]!;
  const wood = WOODS[(ob.tint ?? seed) % WOODS.length]!;
  const W = lw - 0.12;
  const D = ld - 0.12;
  switch (ob.kind) {
    case 'desk': {
      bx(s, 0, 0.72, 0, W, 0.06, D * 0.8, wood);
      bx(s, -W / 2 + 0.05, 0, 0, 0.06, 0.72, D * 0.7, '#3a3f48');
      bx(s, W / 2 - 0.05, 0, 0, 0.06, 0.72, D * 0.7, '#3a3f48');
      bx(s, 0, 0.78, -D * 0.25, 0.6, 0.38, 0.04, '#1c2230');
      bx(l, 0, 0.8, -D * 0.25 + 0.025, 0.54, 0.32, 0.01, '#7fc8ff');
      bx(s, 0.1, 0.78, 0.05, 0.34, 0.02, 0.12, '#2b303a');
      break;
    }
    case 'chair':
      bx(s, 0, 0.42, 0, 0.44, 0.06, 0.44, tint);
      bx(s, 0, 0.48, -0.2, 0.44, 0.48, 0.06, tone(tint, -0.15));
      legs4(s, 0.44, 0.44, 0.42, '#3a3f48', 0.04, 0.04);
      break;
    case 'armchair':
      bx(s, 0, 0.12, 0, W * 0.9, 0.32, D * 0.85, tint);
      bx(s, 0, 0.44, -D * 0.35, W * 0.9, 0.5, 0.16, tone(tint, -0.12));
      bx(s, -W * 0.42, 0.44, 0, 0.12, 0.22, D * 0.85, tone(tint, -0.08));
      bx(s, W * 0.42, 0.44, 0, 0.12, 0.22, D * 0.85, tone(tint, -0.08));
      bx(s, 0, 0, 0, W * 0.8, 0.12, D * 0.7, '#2b2b2b');
      break;
    case 'sofa':
      bx(s, 0, 0.1, 0.02, W, 0.32, D * 0.8, tint);
      bx(s, 0, 0.42, -D * 0.33, W, 0.5, 0.18, tone(tint, -0.12));
      bx(s, -W / 2 + 0.07, 0.42, 0.02, 0.14, 0.22, D * 0.8, tone(tint, -0.06));
      bx(s, W / 2 - 0.07, 0.42, 0.02, 0.14, 0.22, D * 0.8, tone(tint, -0.06));
      for (const k of [-1, 1]) bx(s, (k * W) / 4, 0.42, -D * 0.18, W / 2 - 0.2, 0.18, 0.12, tone(tint, 0.15));
      bx(s, 0, 0, 0, W - 0.1, 0.1, D * 0.7, '#2b2b2b');
      break;
    case 'table':
    case 'meeting_table': {
      const round = ob.kind === 'table' && lw === 1 && ld === 1;
      if (round) {
        cyl(s, 0, 0.72, 0, 0.36, 0.05, wood);
        cyl(s, 0, 0, 0, 0.05, 0.72, '#3a3f48', 'cyl8');
        cyl(s, 0, 0, 0, 0.2, 0.03, '#3a3f48', 'cyl8');
        cyl(s, 0.1, 0.77, 0.05, 0.05, 0.08, '#f6f3ee', 'cyl8');
      } else {
        bx(s, 0, 0.72, 0, W, 0.06, D, wood);
        legs4(s, W, D, 0.72, tone(wood, -0.3));
        if (ob.kind === 'meeting_table') for (let i = 0; i < Math.floor(W / 0.7); i++) bx(s, -W / 2 + 0.35 + i * 0.7, 0.78, 0, 0.22, 0.01, 0.3, '#f6f3ee');
      }
      break;
    }
    case 'plant': {
      cyl(s, 0, 0, 0, 0.16, 0.3, tone(tint, -0.2), 'cyl8');
      const g = ['#3f9e4f', '#4caf6a', '#2f7d3c'];
      s.add('ico1', 0, 0.55, 0, 0.42, 0.45, 0.42, g[seed % 3]!);
      s.add('ico0', 0.08, 0.82, -0.04, 0.28, 0.3, 0.28, g[(seed + 1) % 3]!);
      break;
    }
    case 'lamp':
      cyl(s, 0, 0, 0, 0.14, 0.03, '#2b2b2b', 'cyl8');
      cyl(s, 0, 0.03, 0, 0.025, 1.35, '#2b2b2b', 'cyl8');
      l.add('cone8', 0, 1.42, 0, 0.36, 0.28, 0.36, '#ffe6a8');
      break;
    case 'bookshelf': {
      bx(s, 0, 0, -D * 0.2, W, 1.9, D * 0.55, wood);
      for (let k = 0; k < 4; k++) goods(s, W - 0.1, 0.12 + k * 0.45, -D * 0.2 + 0.05, seed + k, D * 0.5);
      break;
    }
    case 'rug':
      bx(s, 0, 0, 0, W, 0.02, D, tint);
      bx(s, 0, 0.005, 0, W - 0.25, 0.02, D - 0.25, tone(tint, 0.25));
      break;
    case 'tv':
      bx(s, 0, 0, -D * 0.2, W * 0.9, 0.45, D * 0.45, wood);
      bx(s, 0, 0.55, -D * 0.3, W * 0.95, 0.62, 0.05, '#12161e');
      bx(l, 0, 0.59, -D * 0.3 + 0.03, W * 0.88, 0.54, 0.01, '#5aa7e8');
      break;
    case 'bed': {
      bx(s, 0, 0, 0, W, 0.35, D, wood);
      bx(s, 0, 0.35, 0.05, W - 0.08, 0.16, D - 0.15, '#f4f1ea');
      bx(s, 0, 0.45, D * 0.12, W - 0.06, 0.1, D * 0.62, tint);
      for (const k of lw > 1.5 ? [-1, 1] : [0]) bx(s, k * W * 0.24, 0.5, -D / 2 + 0.25, W * (lw > 1.5 ? 0.38 : 0.7), 0.12, 0.3, '#ffffff');
      bx(s, 0, 0, -D / 2 + 0.04, W, 1.0, 0.08, tone(wood, -0.2));
      break;
    }
    case 'kitchen': {
      bx(s, 0, 0, -D * 0.12, W, 0.88, D * 0.7, '#e9e6df');
      bx(s, 0, 0.88, -D * 0.12, W + 0.02, 0.05, D * 0.74, '#3a3f48');
      for (let i = 0; i < Math.floor(W / 0.6); i++) bx(s, -W / 2 + 0.3 + i * 0.6, 0.1, D * 0.24, 0.52, 0.66, 0.02, tone(accent, 0.25));
      cyl(s, -W / 2 + 0.4, 0.93, -D * 0.12, 0.12, 0.01, '#111111');
      cyl(s, -W / 2 + 0.75, 0.93, -D * 0.12, 0.12, 0.01, '#111111');
      bx(s, W / 2 - 0.45, 0.9, -D * 0.12, 0.4, 0.03, 0.3, '#9aa3ad');
      bx(s, 0, 1.55, -D * 0.33, W, 0.6, 0.32, '#e9e6df');
      break;
    }
    case 'counter':
    case 'teller':
    case 'reception': {
      bx(s, 0, 0, 0, W, 1.0, D * 0.75, ob.kind === 'reception' ? accent : wood);
      bx(s, 0, 1.0, 0, W + 0.06, 0.05, D * 0.82, '#f6f3ee');
      bx(s, 0, 0.15, D * 0.38, W - 0.1, 0.7, 0.02, tone(accent, 0.2));
      if (ob.kind === 'teller') bx(s, 0, 1.05, 0, W, 0.55, 0.03, '#bfe0ff');
      else {
        bx(s, W * 0.25, 1.05, -0.05, 0.3, 0.16, 0.26, '#2b303a');
        bx(l, W * 0.25, 1.21, -0.05, 0.24, 0.12, 0.02, '#8be0a0');
      }
      break;
    }
    case 'display': {
      bx(s, 0, 0, -D * 0.1, W, 0.12, D * 0.8, '#d8d2c4');
      bx(s, 0, 0, -D * 0.45, W, 1.7, 0.06, '#d8d2c4');
      for (let k = 0; k < 4; k++) {
        bx(s, 0, 0.12 + k * 0.42, -D * 0.1, W, 0.03, D * 0.75, '#c4bdb0');
        goods(s, W - 0.1, 0.15 + k * 0.42, -D * 0.1, seed + k * 5, D * 0.6);
      }
      break;
    }
    case 'rack': {
      for (const sx of [-1, 1]) bx(s, (sx * W) / 2 - sx * 0.03, 0, 0, 0.05, 2.0, D * 0.8, '#5b6b82');
      for (let k = 0; k < 4; k++) {
        bx(s, 0, 0.1 + k * 0.62, 0, W, 0.04, D * 0.8, '#7d8a9c');
        if (k < 3) for (let i = 0; i < Math.max(1, Math.floor(W / 0.45)); i++) bx(s, -W / 2 + 0.25 + i * 0.45, 0.14 + k * 0.62, 0, 0.36, 0.3 + ((seed + i + k) % 3) * 0.06, D * 0.6, ((seed + i + k) % 4) ? '#c79a5b' : tint);
      }
      break;
    }
    case 'crate':
      bx(s, 0, 0, 0, 0.7, 0.6, 0.7, '#b98a52');
      bx(s, 0, 0.6, 0, 0.72, 0.05, 0.72, '#9a6e3c');
      bx(s, 0.05, 0.65, 0.05, 0.5, 0.42, 0.5, '#c79a5b');
      break;
    case 'machine': {
      bx(s, 0, 0, 0, W, 0.25, D, '#2b3038');
      bx(s, 0, 0.25, -0.05, W * 0.9, 1.2, D * 0.8, tint);
      bx(s, 0, 0.25, D * 0.36, W * 0.9, 0.12, 0.04, '#f2b24a');
      bx(s, W * 0.25, 1.45, 0, 0.3, 0.4, 0.3, '#5b6b82');
      bx(s, -W * 0.2, 0.9, D * 0.36, 0.4, 0.3, 0.03, '#1c2230');
      bx(l, -W * 0.2, 0.93, D * 0.375, 0.34, 0.24, 0.01, '#8be0a0');
      break;
    }
    case 'conveyor': {
      bx(s, 0, 0.55, 0, W, 0.12, D * 0.8, '#2b2b2b');
      for (let i = 0; i < Math.floor(W / 0.9); i++) {
        const x = -W / 2 + 0.45 + i * 0.9;
        bx(s, x, 0, -D * 0.3, 0.06, 0.55, 0.06, '#5b6b82');
        bx(s, x, 0, D * 0.3, 0.06, 0.55, 0.06, '#5b6b82');
        bx(s, x, 0.67, 0, 0.3, 0.22, 0.3, '#c79a5b');
      }
      for (const k of [-1, 1]) bx(s, 0, 0.6, (k * D * 0.8) / 2, W, 0.1, 0.04, '#f2b24a');
      break;
    }
    case 'panel':
      bx(s, 0, 0, -0.1, 0.7, 1.3, 0.4, '#5b6b82');
      bx(l, 0, 0.9, 0.11, 0.5, 0.3, 0.01, '#7fc8ff');
      for (let i = 0; i < 3; i++) bx(l, -0.18 + i * 0.18, 0.6, 0.11, 0.08, 0.08, 0.01, TINTS[i * 2]!);
      break;
    case 'cooler':
      bx(s, 0, 0, 0, 0.35, 0.95, 0.35, '#f6f3ee');
      cyl(s, 0, 0.95, 0, 0.14, 0.4, '#7fc8ff');
      break;
    case 'board':
      bx(s, 0, 0, -D * 0.3, 0.06, 1.0, 0.06, '#3a3f48');
      bx(s, 0, 1.0, -D * 0.3, 0.9, 0.7, 0.05, '#1f2a36');
      bx(l, 0, 1.05, -D * 0.3 + 0.03, 0.8, 0.6, 0.01, tone(accent, 0.3));
      break;
    case 'whiteboard':
      for (const k of [-1, 1]) bx(s, (k * W) / 2.4, 0, -0.1, 0.05, 1.0, 0.05, '#9aa3ad');
      bx(s, 0, 0.9, -0.1, W * 0.85, 0.9, 0.04, '#ffffff');
      bx(s, -0.2, 1.3, -0.07, 0.4, 0.02, 0.01, '#6c8ef0');
      break;
    case 'atm':
      bx(s, 0, 0, -0.05, 0.6, 1.6, 0.55, '#5b6b82');
      bx(l, 0, 1.0, 0.23, 0.4, 0.3, 0.01, '#7fc8ff');
      bx(s, 0, 0.75, 0.25, 0.4, 0.06, 0.08, '#2b2b2b');
      break;
    case 'vault':
      bx(s, 0, 0, -D * 0.3, W, 2.2, 0.3, '#7d8a9c');
      cyl(s, 0, 0.6, -D * 0.3 + 0.17, 0.55, 0.04, '#9aa3ad');
      break;
    case 'bench':
      bx(s, 0, 0.4, 0, W, 0.06, 0.4, wood);
      bx(s, 0, 0.46, -0.18, W, 0.35, 0.05, wood);
      legs4(s, W, 0.4, 0.4, '#2b2b2b', 0.06, 0.05);
      break;
    case 'car': {
      bx(s, 0, 0.18, 0, W * 0.85, 0.5, D * 0.9, tint);
      bx(s, 0, 0.68, -D * 0.05, W * 0.75, 0.42, D * 0.5, '#bfe0ff');
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) s.add('cyl12', sx * W * 0.42, 0.2, sz * D * 0.3, 0.4, 0.18, 0.4, '#1c1c1c', 0, 0, Math.PI / 2);
      bx(l, -W * 0.25, 0.4, D * 0.45, 0.2, 0.1, 0.02, '#fff1c4');
      bx(l, W * 0.25, 0.4, D * 0.45, 0.2, 0.1, 0.02, '#fff1c4');
      break;
    }
    case 'bath':
      bx(s, 0, 0, 0, W, 0.55, D * 0.85, '#f6f3ee');
      bx(s, 0, 0.45, 0, W - 0.2, 0.08, D * 0.6, '#9fd3f0');
      break;
    case 'sink':
      bx(s, 0, 0, -0.1, 0.5, 0.85, 0.4, '#f6f3ee');
      bx(s, 0, 1.2, -0.38, 0.5, 0.6, 0.03, '#cfe8f5');
      break;
    case 'toilet':
      bx(s, 0, 0, -0.05, 0.4, 0.42, 0.5, '#f6f3ee');
      bx(s, 0, 0.42, -0.22, 0.4, 0.45, 0.16, '#f6f3ee');
      break;
    case 'treadmill':
      bx(s, 0, 0, 0, W * 0.7, 0.18, D * 0.9, '#2b2b2b');
      bx(s, 0, 0.18, -D * 0.4, W * 0.6, 1.0, 0.08, '#5b6b82');
      bx(l, 0, 1.1, -D * 0.38, 0.3, 0.15, 0.01, '#8be0a0');
      break;
    case 'weights':
      bx(s, 0, 0, 0, W, 0.7, 0.35, '#3a3f48');
      for (let i = 0; i < 4; i++) cyl(s, -W / 2 + 0.25 + i * 0.45, 0.72, 0, 0.1, 0.12, TINTS[i]!, 'cyl8');
      break;
    default:
      bx(s, 0, 0, 0, W * 0.8, 0.6, D * 0.8, tint);
  }
}

// ------------------------------------------------------------------ the view

interface Walker {
  id?: string;
  ch: Character;
  bubble?: { sp: THREE.Sprite; until: number };
  emote?: { e: Emote; t0: number; until: number };
  pose?: Pose;
  label: THREE.Sprite;
  x: number;
  z: number;
  path: [number, number][];
  phase: number;
  facing: number;
  sit: boolean;
  then?: () => void;
}

/** Body language for emotes (arms and body; the emoji shows above the head). */
function animateEmote(w: Walker, s: number) {
  const ch = w.ch;
  const e = w.emote!.e;
  const wob = Math.sin(s * 12);
  switch (e) {
    case 'wave':
    case 'cheer':
      ch.armR.rotation.x = -2.8;
      ch.armR.rotation.z = 0.25 + wob * 0.35;
      if (e === 'cheer') ch.armL.rotation.x = -2.8;
      break;
    case 'clap': {
      const k = Math.abs(Math.sin(s * 9));
      ch.armL.rotation.x = ch.armR.rotation.x = -1.3;
      ch.armL.rotation.z = -0.5 * k;
      ch.armR.rotation.z = 0.5 * k;
      break;
    }
    case 'dance':
      ch.root.rotation.y += 0.08;
      ch.root.position.y = Math.abs(Math.sin(s * 7)) * 0.06;
      ch.armL.rotation.x = -1.6 + wob * 0.6;
      ch.armR.rotation.x = -1.6 - wob * 0.6;
      break;
    case 'nod':
    case 'think':
    case 'phone':
      ch.armR.rotation.x = -2.1;
      ch.body.position.y = Math.sin(s * 8) * 0.01;
      ch.body.updateMatrix();
      break;
    case 'shake':
      ch.root.rotation.y += Math.sin(s * 14) * 0.04;
      break;
    case 'point':
      ch.armR.rotation.x = -1.6;
      break;
    case 'handshake':
      ch.armR.rotation.x = -1.2 + Math.sin(s * 10) * 0.15;
      break;
    case 'highfive':
      ch.armR.rotation.x = -2.9;
      break;
  }
}

function labelSprite(text: string, color: string, bg = 'rgba(10,13,20,0.72)'): THREE.Sprite {
  const c = document.createElement('canvas');
  const fs = 34;
  const ctx = c.getContext('2d')!;
  ctx.font = `700 ${fs}px system-ui, sans-serif`;
  const w = Math.ceil(ctx.measureText(text).width) + 28;
  c.width = w;
  c.height = fs + 18;
  ctx.font = `700 ${fs}px system-ui, sans-serif`;
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(0, 0, w, c.height, 14);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 14, c.height / 2 + 1);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  sp.scale.set((w / c.height) * 0.32, 0.32, 1);
  sp.renderOrder = 10;
  return sp;
}

export class Interior3D {
  private r: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
  private roomGroup = new THREE.Group();
  private people = new THREE.Group();
  /** Work mission overlay: target marker, product signs over displays, a box in the hands. */
  private marks = new THREE.Group();
  private mission: { signs: Record<string, string>; target: string | null; carry: boolean } = { signs: {}, target: null, carry: false };
  private marker: THREE.Sprite | null = null;
  private drawMarksSoon = false;
  private carried: THREE.Mesh | null = null;
  private mats: { solid: THREE.Material; lit: THREE.Material; glass: THREE.Material; char: THREE.Material; slot: THREE.Material };
  private plan: InteriorPlan | null = null;
  private room: RoomDef | null = null;
  private grid: Uint8Array = new Uint8Array(0);
  private walkers: Walker[] = [];
  private me: Walker | null = null;
  private raf = 0;
  private last = 0;
  private slotsOn = false;
  private ro: ResizeObserver;
  private down: { x: number; y: number } | null = null;
  private liveMode = false;
  private meId: string | null = null;

  constructor(
    private canvas: HTMLCanvasElement,
    private ev: InteriorEvents,
  ) {
    const q = resolveQuality();
    this.r = new THREE.WebGLRenderer({ canvas, antialias: q.antialias, alpha: false });
    this.r.setPixelRatio(Math.min(window.devicePixelRatio || 1, q.pixelRatio));
    this.r.outputColorSpace = THREE.SRGBColorSpace;
    this.r.toneMapping = THREE.ACESFilmicToneMapping;
    this.r.shadowMap.enabled = q.shadows;
    this.r.shadowMap.type = q.softShadows ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    this.scene.background = col('#0d1119');
    this.scene.add(new THREE.HemisphereLight('#fff6e8', '#3b4252', 1.5));
    const key = new THREE.DirectionalLight('#fff1dc', 2.2);
    key.position.set(6, 12, 9);
    key.castShadow = q.shadows;
    key.shadow.mapSize.set(q.shadowMap, q.shadowMap);
    key.shadow.camera.left = key.shadow.camera.bottom = -12;
    key.shadow.camera.right = key.shadow.camera.top = 12;
    key.shadow.bias = -0.0006;
    this.scene.add(key, key.target);
    const std = (o: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.8, ...o });
    this.mats = {
      solid: std(),
      lit: new THREE.MeshBasicMaterial({ vertexColors: true }),
      glass: std({ transparent: true, opacity: 0.5, roughness: 0.1 }),
      char: std({ roughness: 0.7 }),
      slot: new THREE.MeshBasicMaterial({ color: '#22d3ee', transparent: true, opacity: 0.6, depthWrite: false }),
    };
    this.scene.add(this.roomGroup, this.people, this.marks);
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas);
    canvas.addEventListener('pointerdown', this.onDown);
    canvas.addEventListener('pointerup', this.onUp);
    this.resize();
    this.raf = requestAnimationFrame(this.tick);
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.canvas.removeEventListener('pointerdown', this.onDown);
    this.canvas.removeEventListener('pointerup', this.onUp);
    this.clear(this.roomGroup);
    this.clear(this.people);
    this.r.dispose();
  }

  private clear(g: THREE.Group) {
    for (const ch of [...g.children]) {
      g.remove(ch);
      ch.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry && g === this.roomGroup) m.geometry.dispose();
        if ((o as THREE.Sprite).isSprite) ((o as THREE.Sprite).material as THREE.SpriteMaterial).map?.dispose();
      });
    }
  }

  private resize() {
    const w = this.canvas.clientWidth || 1;
    const h = this.canvas.clientHeight || 1;
    this.r.setSize(w, h, false);
    this.fit();
  }

  /** Fit the room in view: iso camera from the south-east. The room's box is projected into view space and
   * framed into the screen area left free by the top bar and the bottom controls. */
  private fit() {
    if (!this.room) return;
    const { w, d } = this.room;
    const W = this.canvas.clientWidth || 1;
    const H = this.canvas.clientHeight || 1;
    const c = new THREE.Vector3(w / 2, 0.9, d / 2);
    const dir = new THREE.Vector3(1, 1.05, 1.15).normalize();
    this.cam.position.copy(c).addScaledVector(dir, 40);
    this.cam.lookAt(c);
    this.cam.updateMatrixWorld();
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    const v = new THREE.Vector3();
    for (const x of [-WALL_T, w]) for (const y of [0, WALL_H]) for (const z of [-WALL_T, d]) {
      v.set(x, y, z).applyMatrix4(this.cam.matrixWorldInverse);
      x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y);
    }
    const padTop = 78, padBottom = 128, padX = 12;
    const availH = Math.max(80, H - padTop - padBottom);
    // world units per CSS pixel; never zoom in so far that a tiny room looks like a toy
    const s = Math.max((x1 - x0) / Math.max(80, W - 2 * padX), (y1 - y0) / availH, 0.012);
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    this.cam.left = cx - (W / 2) * s;
    this.cam.right = cx + (W / 2) * s;
    this.cam.top = cy + (padTop + availH / 2) * s;
    this.cam.bottom = this.cam.top - H * s;
    this.cam.zoom = 1;
    this.cam.updateProjectionMatrix();
  }

  /** Show a room. `fromDoor` = id of the door we come through (the local player appears there). */
  show(plan: InteriorPlan, roomId: string, fromDoor: string | null, people: InteriorPerson[], myLook: Appearance | null, slots: boolean) {
    this.plan = plan;
    this.slotsOn = slots;
    const room = plan.rooms.find((r) => r.id === roomId) ?? plan.rooms[0]!;
    this.room = room;
    this.grid = roomGrid(room);
    this.clear(this.roomGroup);
    this.buildRoom(room, plan);
    this.fit();
    this.placePeople(room, plan, fromDoor, people, myLook);
  }

  // ---------------------------------------------------------------- live mode (room server)

  /** Enter a room as the room server describes it: everyone (me included) where the server says they are. */
  live(plan: InteriorPlan, roomId: string, members: RtMember[], meId: string, slots: boolean) {
    this.liveMode = true;
    this.meId = meId;
    this.plan = plan;
    this.slotsOn = slots;
    const room = plan.rooms.find((r) => r.id === roomId) ?? plan.rooms[0]!;
    this.room = room;
    this.grid = roomGrid(room);
    this.clear(this.roomGroup);
    this.buildRoom(room, plan);
    this.fit();
    this.clear(this.people);
    this.walkers = [];
    this.me = null;
    for (const m of members) this.join(m);
  }

  join(m: RtMember) {
    if (!this.liveMode || !this.room || m.room !== this.room.id || this.byId(m.id)) return;
    const first = m.path[0] ?? [0, 0];
    const mine = m.id === this.meId;
    const w = this.walker(m.look, mine ? '★' : m.name, mine ? '#ffd36b' : m.status === 'meeting' ? '#a5b4fc' : '#ffffff', first[0] + 0.5, first[1] + 0.5);
    if (!w) return;
    w.id = m.id;
    if (mine) this.me = w;
    w.path = m.path.slice(1).map(([x, y]) => [x, y]);
    this.applyPose(w, m.pose, m.obj);
  }

  leave(id: string) {
    const w = this.byId(id);
    if (!w) return;
    this.people.remove(w.ch.root);
    this.walkers = this.walkers.filter((x) => x !== w);
    if (this.me === w) this.me = null;
  }

  /** A path from the server. Mine is already being walked locally unless the server chose another goal. */
  move(id: string, path: [number, number][]) {
    const w = this.byId(id);
    if (!w) return;
    const goal = path[path.length - 1];
    if (w === this.me) {
      const mine = w.path[w.path.length - 1];
      if (goal && mine && mine[0] === goal[0] && mine[1] === goal[1]) return;
    }
    w.sit = false;
    w.pose = 'stand';
    w.path = path.map(([x, y]) => [x, y]);
  }

  update(id: string, pose: Pose, obj: string | null, path: [number, number][]) {
    const w = this.byId(id);
    if (!w) return;
    if (w !== this.me || pose !== 'stand') w.path = path.slice(1).map(([x, y]) => [x, y]);
    this.applyPose(w, pose, obj);
  }

  private applyPose(w: Walker, pose: Pose, obj: string | null) {
    w.pose = pose;
    w.sit = false;
    const ob = obj ? this.room?.objects.find((o) => o.id === obj) : undefined;
    if (!ob) return;
    const face = [0, Math.PI / 2, Math.PI, -Math.PI / 2][ob.rot]!;
    if (pose === 'sit' || pose === 'sleep') {
      // on the seat itself
      w.path = [];
      w.x = ob.x + 0.5;
      w.z = ob.y + 0.5;
      w.sit = true;
      w.facing = face;
    } else if (pose === 'work') w.facing = Math.atan2(ob.x + ob.w / 2 - w.x, ob.y + ob.d / 2 - w.z);
  }

  /** A short message above someone's head for a few seconds. */
  say(id: string, text: string) {
    const w = this.byId(id);
    if (!w) return;
    if (w.bubble) w.ch.root.remove(w.bubble.sp);
    const sp = labelSprite(text, '#0b1220', '#ffffff');
    sp.position.set(0, 1.0, 0);
    sp.scale.multiplyScalar(1.15 / CHAR_SCALE);
    w.ch.root.add(sp);
    w.bubble = { sp, until: performance.now() + 4500 };
  }

  emote(id: string, e: Emote, icon: string) {
    const w = this.byId(id);
    if (!w) return;
    const now = performance.now();
    w.emote = { e, t0: now, until: now + (e === 'dance' ? 4000 : 2200) };
    this.say(id, icon);
  }

  /** Walk to a door of the current room and go through (used by the room chips). */
  useDoor(id: string): boolean {
    const room = this.room;
    const d = room?.doors.find((x) => x.id === id);
    if (!room || !d) return false;
    this.tapCell(room, d.x, d.y);
    return true;
  }

  /** Walk to an object of the current room and use it, as if it was tapped (mission "Go" button). */
  useObject(id: string): boolean {
    const room = this.room;
    const ob = room?.objects.find((o) => o.id === id);
    if (!room || !ob) return false;
    this.tapCell(room, ob.x, ob.y);
    return true;
  }

  private byId(id: string): Walker | undefined {
    return this.walkers.find((w) => w.id === id);
  }

  setSlots(on: boolean) {
    if (this.plan && this.room && on !== this.slotsOn) {
      this.slotsOn = on;
      this.clear(this.roomGroup);
      this.buildRoom(this.room, this.plan);
    }
  }

  /**
   * Work mission overlay. `signs` = text above objects (product category on each display), `target` = object to
   * go to next (a bouncing arrow), `carry` = the local player holds a box.
   */
  setMission(signs: Record<string, string>, target: string | null, carry: boolean) {
    this.mission = { signs, target, carry };
    this.drawMarks();
  }

  private drawMarks() {
    this.clear(this.marks);
    this.marker = null;
    const room = this.room;
    if (!room) return;
    for (const ob of room.objects) {
      const text = this.mission.signs[ob.id];
      if (!text) continue;
      const sp = labelSprite(text, '#ffffff', 'rgba(16,24,40,0.82)');
      sp.position.set(ob.x + ob.w / 2, 1.75, ob.y + ob.d / 2);
      this.marks.add(sp);
    }
    const tgt = this.mission.target ? room.objects.find((o) => o.id === this.mission.target) : undefined;
    if (tgt) {
      const sp = labelSprite('▼', '#06222b', '#ffd36b');
      sp.position.set(tgt.x + tgt.w / 2, 1.45, tgt.y + tgt.d / 2);
      sp.scale.multiplyScalar(1.3);
      this.marks.add(sp);
      this.marker = sp;
    }
  }

  private buildRoom(room: RoomDef, plan: InteriorPlan) {
    this.drawMarksSoon = true;
    const st = plan.style;
    const s = new Builder();
    const l = new Builder();
    const g = new Builder();
    const floorC = col(st.floor[room.tone]);
    // floor
    bx(s, room.w / 2, -0.2, room.d / 2, room.w + WALL_T * 2, 0.2, room.d + WALL_T * 2, tone(floorC, -0.35));
    for (let y = 0; y < room.d; y++)
      for (let x = 0; x < room.w; x++) {
        const v = ((x * 7 + y * 13 + plan.seed) % 5) * 0.012;
        if (room.tone === 'wood') {
          for (let k = 0; k < 3; k++) s.flat(x + 0.01, y + k / 3 + 0.01, x + 0.99, y + (k + 1) / 3 - 0.01, 0, tone(floorC, ((x + k * 3 + y * 5) % 4) * 0.03 - 0.04));
        } else if (room.tone === 'tile' || room.tone === 'marble') {
          s.flat(x + 0.02, y + 0.02, x + 0.98, y + 0.98, 0, (x + y) % 2 && room.tone === 'tile' ? tone(floorC, -0.05 + v) : tone(floorC, v));
        } else s.flat(x, y, x + 1, y + 1, 0, tone(floorC, v - 0.02));
      }
    const wallC = col(st.wall);
    const lowC = col(st.wallLow);
    const doorAt = new Map(room.doors.map((dr) => [`${dr.x},${dr.y}`, dr]));
    // north wall (z = 0) and west wall (x = 0), cut by door openings
    const wallSeg = (axis: 'n' | 'w', from: number, to: number) => {
      if (to <= from) return;
      const len = to - from;
      if (axis === 'n') {
        s.box(from, 0, -WALL_T, len, WALL_H, WALL_T, wallC);
        s.box(from, 0, -0.02, len, 0.95, 0.03, lowC);
        s.box(from, 0.95, -0.03, len, 0.05, 0.04, st.trim);
        s.box(from, 0, -0.04, len, 0.12, 0.05, st.trim);
      } else {
        s.box(-WALL_T, 0, from, WALL_T, WALL_H, len, tone(wallC, -0.08));
        s.box(-0.02, 0, from, 0.03, 0.95, len, tone(lowC, -0.08));
        s.box(-0.03, 0.95, from, 0.04, 0.05, len, st.trim);
        s.box(-0.04, 0, from, 0.05, 0.12, len, st.trim);
      }
    };
    const cut = (axis: 'n' | 'w', n: number) => {
      let start = axis === 'n' ? -WALL_T : -WALL_T;
      for (let i = 0; i < n; i++) {
        const dr = axis === 'n' ? doorAt.get(`${i},0`) : doorAt.get(`0,${i}`);
        if (dr && dr.kind !== 'exit' && (axis === 'n' ? dr.y === 0 : dr.x === 0)) {
          wallSeg(axis, start, i + 0.05);
          if (dr.kind === 'stairs') this.stairs(s, axis, i, st.trim, (dr.floor ?? 2) > room.floor);
          else this.doorway(s, l, axis, i, dr.kind === 'elevator', st.trim, dr.floor);
          start = i + 0.95;
        }
      }
      wallSeg(axis, start, n);
    };
    cut('n', room.w);
    cut('w', room.d);
    // windows on the north wall where nothing tall stands and no door is
    const tall = (x: number) => room.objects.some((o) => o.y === 0 && x >= o.x && x < o.x + o.w && ['rack', 'bookshelf', 'display', 'kitchen', 'vault', 'machine', 'tv', 'whiteboard', 'board'].includes(o.kind));
    for (let x = 1; x < room.w - 1; x += 2) {
      if (doorAt.has(`${x},0`) || tall(x) || room.floor < 0) continue;
      s.box(x + 0.1, 1.15, -0.05, 0.8, 1.15, 0.06, st.trim);
      l.box(x + 0.16, 1.21, -0.03, 0.68, 1.03, 0.05, room.floor > 1 ? '#a9d3f5' : '#cfe9f7');
      s.box(x + 0.48, 1.21, -0.01, 0.04, 1.03, 0.03, st.trim);
    }
    // corner pillar
    s.box(-WALL_T, 0, -WALL_T, WALL_T, WALL_H + 0.02, WALL_T, tone(wallC, -0.15));
    // ceiling lights hint: a strip of light on top of the walls
    s.box(-WALL_T, WALL_H, -WALL_T, room.w + WALL_T, 0.06, WALL_T + 0.02, st.trim);
    s.box(-WALL_T, WALL_H, -WALL_T, WALL_T + 0.02, 0.06, room.d + WALL_T, st.trim);
    // doors on the front edges and exits: floor mats
    for (const dr of room.doors) {
      const front = dr.kind === 'exit' || !(dr.y === 0 || dr.x === 0);
      if (!front) continue;
      const c = dr.kind === 'exit' ? st.accent : '#6b7280';
      s.box(dr.x + 0.08, 0.005, dr.y + 0.08, 0.84, 0.025, 0.84, c);
      s.box(dr.x + 0.2, 0.01, dr.y + 0.2, 0.6, 0.025, 0.6, tone(c, 0.3));
      if (dr.kind === 'exit') l.add('cone6', dr.x + 0.5, 0.06, dr.y + 0.55, 0.3, 0.04, 0.3, '#ffffff');
    }
    // objects
    room.objects.forEach((ob, i) => {
      const rot = ob.rot;
      const lw = rot % 2 ? ob.d : ob.w;
      const ld = rot % 2 ? ob.w : ob.d;
      const ms: M = { s: new Builder(), l: new Builder() };
      model(ms, ob, lw, ld, st.accent, plan.seed + i);
      const m = new THREE.Matrix4().compose(new THREE.Vector3(ob.x + ob.w / 2, 0, ob.y + ob.d / 2), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), [0, Math.PI / 2, Math.PI, -Math.PI / 2][rot]!), new THREE.Vector3(1, 1, 1));
      merge(s, ms.s, m);
      merge(l, ms.l, m);
    });
    const add = (b: Builder, mat: THREE.Material, shadow: boolean) => {
      const geo = b.geometry();
      if (!geo) return;
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = shadow;
      mesh.receiveShadow = shadow;
      this.roomGroup.add(mesh);
    };
    add(s, this.mats.solid, true);
    add(l, this.mats.lit, false);
    add(g, this.mats.glass, false);
    if (this.slotsOn) for (const sl of plan.slots.filter((x) => x.room === room.id)) {
      const filled = room.objects.some((o) => o.id === `decor:${sl.id}`);
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(sl.w - 0.12, 0.04, sl.d - 0.12), this.mats.slot);
      mesh.position.set(sl.x + sl.w / 2, filled ? 0.02 : 0.03, sl.y + sl.d / 2);
      mesh.userData.slot = sl;
      if (!filled) this.roomGroup.add(mesh);
      const sp = labelSprite(filled ? '✎' : '+', '#22d3ee');
      sp.userData.slot = sl;
      sp.position.set(sl.x + sl.w / 2, filled ? 1.6 : 0.5, sl.y + sl.d / 2);
      this.roomGroup.add(sp);
    }
  }

  /** An open stairwell in the back wall: steps climb away from the room (up) or drop below it (down). */
  private stairs(s: Builder, axis: 'n' | 'w', i: number, trim: string, up: boolean) {
    // (along the wall, height, into the wall) → world; "into" grows away from the room
    const b = (a: number, y: number, into: number, wa: number, h: number, wi: number, c: string | THREE.Color) =>
      axis === 'n' ? s.box(i + a, y, -into - wi, wa, h, wi, c) : s.box(-into - wi, y, i + a, wi, h, wa, c);
    b(0.05, 0, -0.04, 0.1, 2.15, WALL_T + 0.04, trim);
    b(0.85, 0, -0.04, 0.1, 2.15, WALL_T + 0.04, trim);
    b(0.05, 2.15, 0, 0.9, WALL_H - 2.15, WALL_T, col('#ffffff').lerp(col(trim), 0.5));
    b(0.15, 0, WALL_T, 0.7, 2.15, 0.02, '#20242c'); // dark stairwell behind
    if (up) for (let k = 0; k < 5; k++) b(0.15, 0, k * 0.03 - 0.02, 0.7, 0.16 + k * 0.18, 0.03, tone('#b98a5c', -k * 0.05));
    else {
      b(0.15, -0.01, -0.02, 0.7, 0.03, WALL_T + 0.02, '#3a3f48');
      for (let k = 0; k < 3; k++) b(0.2 + k * 0.001, 0.7 - k * 0.22, WALL_T - 0.01, 0.6, 0.03, 0.01, '#565c66');
    }
    // handrail
    b(0.12, 0.95, -0.03, 0.04, 0.04, 0.06, '#4b3727');
    b(0.12, 0, -0.03, 0.04, 0.95, 0.04, '#4b3727');
  }

  private doorway(s: Builder, l: Builder, axis: 'n' | 'w', i: number, lift: boolean, trim: string, floor?: number) {
    const frame = lift ? '#9aa3ad' : trim;
    const leaf = lift ? '#c4ccd6' : '#8a5a34';
    if (axis === 'n') {
      s.box(i + 0.05, 0, -WALL_T, 0.1, 2.15, WALL_T + 0.04, frame);
      s.box(i + 0.85, 0, -WALL_T, 0.1, 2.15, WALL_T + 0.04, frame);
      s.box(i + 0.05, 2.15, -WALL_T, 0.9, WALL_H - 2.15, WALL_T, col('#ffffff').lerp(col(frame), 0.5));
      s.box(i + 0.15, 0, -0.06, 0.7, 2.1, 0.04, leaf);
      if (lift) s.box(i + 0.495, 0, -0.03, 0.01, 2.1, 0.02, '#6b7280');
      else s.box(i + 0.72, 1.0, -0.02, 0.06, 0.04, 0.06, '#d4af37');
      if (lift) l.box(i + 0.35, 2.2, -0.02, 0.3, 0.16, 0.02, '#ffb347');
    } else {
      s.box(-WALL_T, 0, i + 0.05, WALL_T + 0.04, 2.15, 0.1, frame);
      s.box(-WALL_T, 0, i + 0.85, WALL_T + 0.04, 2.15, 0.1, frame);
      s.box(-WALL_T, 2.15, i + 0.05, WALL_T, WALL_H - 2.15, 0.9, col('#ffffff').lerp(col(frame), 0.5));
      s.box(-0.06, 0, i + 0.15, 0.04, 2.1, 0.7, tone(leaf, -0.08));
      if (lift) s.box(-0.03, 0, i + 0.495, 0.02, 2.1, 0.01, '#6b7280');
      else s.box(-0.02, 1.0, i + 0.22, 0.06, 0.04, 0.06, '#d4af37');
      if (lift) l.box(-0.02, 2.2, i + 0.35, 0.02, 0.16, 0.3, '#ffb347');
    }
    void floor;
  }

  // ---------------------------------------------------------------- people

  private walker(look: Appearance | null, name: string, color: string, x: number, z: number): Walker | null {
    if (!look) return null;
    const ch = makeCharacter(look, this.mats.char, true);
    ch.root.scale.setScalar(CHAR_SCALE);
    ch.root.position.set(x, 0, z);
    const label = labelSprite(name, color);
    label.position.set(0, 0.78, 0);
    label.scale.multiplyScalar(1 / CHAR_SCALE);
    ch.root.add(label);
    this.people.add(ch.root);
    const w: Walker = { ch, label, x, z, path: [], phase: Math.random() * 6, facing: 0, sit: false };
    this.walkers.push(w);
    return w;
  }

  private freeCells(room: RoomDef): [number, number][] {
    const out: [number, number][] = [];
    for (let y = 0; y < room.d; y++) for (let x = 0; x < room.w; x++) if (!this.grid[y * room.w + x] && !room.doors.some((d) => d.x === x && d.y === y)) out.push([x, y]);
    return out;
  }

  private placePeople(room: RoomDef, plan: InteriorPlan, fromDoor: string | null, people: InteriorPerson[], myLook: Appearance | null) {
    this.clear(this.people);
    this.walkers = [];
    this.me = null;
    const free = this.freeCells(room);
    const used = new Set<string>();
    const take = (cells: [number, number][]) => {
      const c = cells.find(([x, y]) => !used.has(`${x},${y}`));
      if (c) used.add(`${c[0]},${c[1]}`);
      return c;
    };
    // workers at the work stations of this room, others standing around the room they would be in
    const work = room.objects.filter((o) => o.actions.includes('work') || o.actions.includes('shop') || o.actions.includes('cook'));
    const entry = room.id === plan.entry.room;
    let wi = 0;
    for (const p of people) {
      if (p.me) continue;
      let cell: [number, number] | undefined;
      if (p.role === 'worker') {
        const ob = work[wi++ % Math.max(1, work.length)];
        if (!ob) continue;
        const around: [number, number][] = [];
        for (let y = ob.y - 1; y <= ob.y + ob.d; y++) for (let x = ob.x - 1; x <= ob.x + ob.w; x++) if (x >= 0 && y >= 0 && x < room.w && y < room.d && !this.grid[y * room.w + x] && ((x >= ob.x && x < ob.x + ob.w) || (y >= ob.y && y < ob.y + ob.d))) around.push([x, y]);
        cell = take(around);
      } else if (entry || p.role === 'owner') {
        const h = [...p.publicId].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7) >>> 0;
        cell = take(free.slice(h % Math.max(1, free.length)).concat(free));
      }
      if (!cell) continue;
      const w = this.walker(p.appearance, p.name, p.role === 'worker' ? '#8be0a0' : '#ffffff', cell[0] + 0.5, cell[1] + 0.5);
      if (w) w.facing = Math.PI * (0.2 + ((cell[0] + cell[1]) % 4) * 0.4);
    }
    // me: at the door I came through (or the room's entry door), one step inside
    const door = room.doors.find((d) => d.id === fromDoor) ?? room.doors.find((d) => d.kind === 'exit') ?? room.doors[0];
    if (myLook && door) {
      const [sx, sy] = this.stepInside(room, door.x, door.y);
      this.me = this.walker(myLook, '★', '#ffd36b', door.x + 0.5, door.y + 0.5);
      if (this.me) this.walkTo(sx, sy);
    }
  }

  private stepInside(room: RoomDef, x: number, y: number): [number, number] {
    const opts: [number, number][] = [
      [x, y - 1],
      [x - 1, y],
      [x + 1, y],
      [x, y + 1],
    ];
    if (y === 0) opts.unshift([x, 1]);
    if (x === 0) opts.unshift([1, y]);
    return opts.find(([a, b]) => a >= 0 && b >= 0 && a < room.w && b < room.d && !this.grid[b * room.w + a]) ?? [x, y];
  }

  private path(fx: number, fy: number, tx: number, ty: number): [number, number][] | null {
    const room = this.room!;
    const W = room.w;
    const prev = new Int32Array(W * room.d).fill(-1);
    const start = fy * W + fx;
    const goal = ty * W + tx;
    prev[start] = start;
    const q = [start];
    for (let qi = 0; qi < q.length; qi++) {
      const c = q[qi]!;
      if (c === goal) break;
      const x = c % W;
      const y = (c - x) / W;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= room.d) continue;
        const k = ny * W + nx;
        if (prev[k] !== -1 || (this.grid[k] && k !== goal)) continue;
        prev[k] = c;
        q.push(k);
      }
    }
    if (prev[goal] === -1) return null;
    const out: [number, number][] = [];
    for (let c = goal; c !== start; c = prev[c]!) out.push([c % W, Math.floor(c / W)]);
    return out.reverse();
  }

  private walkTo(tx: number, ty: number, then?: () => void): boolean {
    const me = this.me;
    if (!me || !this.room) return false;
    const fx = Math.min(this.room.w - 1, Math.max(0, Math.floor(me.x)));
    const fy = Math.min(this.room.d - 1, Math.max(0, Math.floor(me.z)));
    const p = this.path(fx, fy, tx, ty);
    if (!p) return false;
    me.path = p;
    me.sit = false;
    me.then = then;
    if (!p.length) then?.();
    return true;
  }

  // ---------------------------------------------------------------- input

  private onDown = (e: PointerEvent) => {
    this.down = { x: e.clientX, y: e.clientY };
  };

  private onUp = (e: PointerEvent) => {
    if (!this.down || Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) > 12) return;
    this.down = null;
    const room = this.room;
    if (!room) return;
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.cam);
    // another player?
    if (this.ev.onPerson)
      for (const h of ray.intersectObjects(this.people.children, true)) {
        let o: THREE.Object3D | null = h.object;
        while (o && o.parent !== this.people) o = o.parent;
        const w = this.walkers.find((x) => x.ch.root === o);
        if (w?.id && w !== this.me) return this.ev.onPerson(w.id);
        if (w) break;
      }
    // hit an object first (anything above the floor), then the floor
    const hits = ray.intersectObjects(this.roomGroup.children, false);
    let cell: [number, number] | null = null;
    for (const h of hits) {
      // a furniture spot (its floor marker or its label) opens the picker directly
      const sl = h.object.userData.slot as DecorSlot | undefined;
      if (sl && this.slotsOn && this.ev.onSlot) return this.ev.onSlot(sl);
      if (!h.face) continue; // other sprites (name labels) are not things to tap
      const p = h.point;
      if (p.x < -0.05 || p.z < -0.05) {
        // the back walls: a door in them?
        const dx = p.z < -0.05 ? Math.floor(p.x) : 0;
        const dy = p.x < -0.05 ? Math.floor(p.z) : 0;
        const dr = room.doors.find((d) => d.x === dx && d.y === dy);
        if (dr) cell = [dr.x, dr.y];
        break;
      }
      cell = [Math.floor(p.x - h.face!.normal.x * 0.01), Math.floor(p.z - h.face!.normal.z * 0.01)];
      break;
    }
    if (!cell) {
      const t = -ray.ray.origin.y / ray.ray.direction.y;
      const p = ray.ray.origin.clone().addScaledVector(ray.ray.direction, t);
      cell = [Math.floor(p.x), Math.floor(p.z)];
    }
    const [x, y] = cell;
    if (x < 0 || y < 0 || x >= room.w || y >= room.d) return;
    this.tapCell(room, x, y);
  };

  private tapCell(room: RoomDef, x: number, y: number) {
    const plan = this.plan!;
    if (this.slotsOn && this.ev.onSlot) {
      const sl = plan.slots.find((s) => s.room === room.id && x >= s.x && x < s.x + s.w && y >= s.y && y < s.y + s.d);
      if (sl) return this.ev.onSlot(sl);
    }
    const door = room.doors.find((d) => d.x === x && d.y === y);
    if (door) {
      const go = () => (door.kind === 'exit' ? this.ev.onExit() : this.ev.onDoor(door.to, door.toDoor, door.id));
      if (this.liveMode && door.kind !== 'exit') {
        // the server checks you are at the door and allowed through; walk to the cell in front of it
        const [sx, sy] = this.stepInside(room, x, y);
        if (!this.liveWalk(sx, sy, go)) go();
        return;
      }
      if (!this.walkTo(x, y, go)) go();
      return;
    }
    const ob = room.objects.find((o) => !o.walkable && x >= o.x && x < o.x + o.w && y >= o.y && y < o.y + o.d);
    if (ob) {
      const seat = ob.actions.includes('sit');
      const cells: [number, number][] = [];
      for (let yy = ob.y - 1; yy <= ob.y + ob.d; yy++) for (let xx = ob.x - 1; xx <= ob.x + ob.w; xx++) if (xx >= 0 && yy >= 0 && xx < room.w && yy < room.d && !this.grid[yy * room.w + xx] && ((xx >= ob.x && xx < ob.x + ob.w) || (yy >= ob.y && yy < ob.y + ob.d))) cells.push([xx, yy]);
      const me = this.me;
      cells.sort((a, b) => (me ? Math.hypot(a[0] + 0.5 - me.x, a[1] + 0.5 - me.z) - Math.hypot(b[0] + 0.5 - me.x, b[1] + 0.5 - me.z) : 0));
      if (this.liveMode) {
        // walk next to it; the server decides whether you may sit / use it (seats can be taken)
        const near = cells[0];
        const action = ob.actions[0];
        const fire = () => {
          if (action) this.ev.onUse?.(ob, action);
          this.ev.onObject?.(ob);
        };
        if (near && !this.liveWalk(near[0], near[1], fire)) fire();
        return;
      }
      const target = seat ? ([ob.x, ob.y] as [number, number]) : cells[0];
      if (target)
        this.walkTo(target[0], target[1], () => {
          if (seat && this.me) {
            this.me.sit = true;
            this.me.facing = [0, Math.PI / 2, Math.PI, -Math.PI / 2][ob.rot]!;
          }
          this.ev.onObject?.(ob);
        });
      return;
    }
    if (!this.grid[y * room.w + x]) {
      if (this.liveMode) this.liveWalk(x, y);
      else this.walkTo(x, y);
    }
  }

  /** Walk at once on screen and tell the server (it validates and broadcasts the same path). */
  private liveWalk(x: number, y: number, then?: () => void): boolean {
    if (this.me) {
      this.me.sit = false;
      this.me.pose = 'stand';
    }
    const ok = this.walkTo(x, y, then);
    if (ok) this.ev.onWalk?.(x, y);
    return ok;
  }

  // ---------------------------------------------------------------- loop

  private tick = (t: number) => {
    this.raf = requestAnimationFrame(this.tick);
    const dt = Math.min(0.05, (t - (this.last || t)) / 1000);
    this.last = t;
    for (const w of this.walkers) {
      let moving = 0;
      const next = w.path[0];
      if (next) {
        const tx = next[0] + 0.5;
        const tz = next[1] + 0.5;
        const dx = tx - w.x;
        const dz = tz - w.z;
        const dist = Math.hypot(dx, dz);
        const step = 2.6 * dt;
        if (dist <= step) {
          w.x = tx;
          w.z = tz;
          w.path.shift();
          if (!w.path.length && w.then) {
            const f = w.then;
            w.then = undefined;
            f();
          }
        } else {
          w.x += (dx / dist) * step;
          w.z += (dz / dist) * step;
        }
        w.facing = Math.atan2(dx, dz);
        moving = 1;
      }
      w.phase += dt * (moving ? 9 : 2);
      pose(w.ch, w.phase, moving);
      w.ch.root.position.set(w.x, w.sit ? -0.12 : 0, w.z);
      w.ch.root.rotation.y += ((((w.facing - w.ch.root.rotation.y + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) - Math.PI) * Math.min(1, dt * 12);
      if (w.sit) {
        w.ch.legL.rotation.x = w.ch.legR.rotation.x = -1.4;
        if (w.pose === 'sleep') w.ch.root.rotation.x = -Math.PI / 2.4;
      } else w.ch.root.rotation.x = 0;
      const now = performance.now();
      if (!moving && w.pose === 'work') {
        // typing / working with the hands
        const k = Math.sin(t / 110);
        w.ch.armL.rotation.x = -1.1 + k * 0.15;
        w.ch.armR.rotation.x = -1.1 - k * 0.15;
      }
      if (w.emote) {
        if (now > w.emote.until) w.emote = undefined;
        else animateEmote(w, (now - w.emote.t0) / 1000);
      }
      if (w.bubble && now > w.bubble.until) {
        w.ch.root.remove(w.bubble.sp);
        (w.bubble.sp.material as THREE.SpriteMaterial).map?.dispose();
        w.bubble = undefined;
      }
    }
    if (this.drawMarksSoon) {
      this.drawMarksSoon = false;
      this.drawMarks();
    }
    if (this.marker) this.marker.position.y = 1.45 + Math.abs(Math.sin(t / 260)) * 0.22;
    // the box in my hands follows whichever walker is me (it is rebuilt when the room changes)
    const holder = this.mission.carry ? this.me : null;
    if (this.carried && this.carried.parent !== holder?.ch.root) {
      this.carried.parent?.remove(this.carried);
      if (!holder) this.carried = null;
    }
    if (holder) {
      if (!this.carried) {
        this.carried = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.12, 0.13), new THREE.MeshStandardMaterial({ color: '#c08a52', roughness: 0.85 }));
        this.carried.position.set(0, 0.27, 0.13);
      }
      if (this.carried.parent !== holder.ch.root) holder.ch.root.add(this.carried);
      holder.ch.armL.rotation.x = -1.2;
      holder.ch.armR.rotation.x = -1.2;
    }
    this.r.render(this.scene, this.cam);
  };
}
