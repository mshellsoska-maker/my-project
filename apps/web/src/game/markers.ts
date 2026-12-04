/**
 * Icons floating over buildings: personal markers (my home, my work, my businesses, my organization) and
 * subtle markers for city services (job center, bank, shops…). Purely visual.
 *
 * Cheap by design: every marker is one instance of a camera-facing quad in a SINGLE draw call, textured from a
 * small canvas atlas drawn at start-up (Dark Glass discs with lucide glyphs, ISC licence, already a project
 * dependency). Markers keep a constant on-screen size and fade by zoom level per tier.
 */
import * as THREE from 'three';
import { Banknote, Briefcase, BriefcaseBusiness, Bus, Coffee, Coins, Flag, Hammer, House, KeyRound, Landmark, ShoppingBag, Store, Users, type LucideIcon, type LucideIconData, type LucideIconNode } from 'lucide-react';
import { getBuilding, type BuildingDTO } from '@parallel/shared';

export type MarkerKind = 'home' | 'work' | 'business' | 'property' | 'org' | 'job' | 'bank' | 'hall' | 'bus' | 'market' | 'shop' | 'cafe' | 'community' | 'builder' | 'hq';

/** 0 personal (always shown), 1 key city services, 2 other services (only when zoomed in). */
type Tier = 0 | 1 | 2;

interface Look {
  icon: LucideIcon;
  tier: Tier;
  /** Ring / glyph accent; personal markers get a filled disc in `fill`. */
  accent: string;
  fill?: [string, string];
  glyph?: string;
}

const GOLD = '#FBBF24';
const CYAN = '#22D3EE';
const TEXT = '#F1F5F9';

const LOOKS: Record<MarkerKind, Look> = {
  home: { icon: House, tier: 0, accent: GOLD, fill: ['#FCD34D', '#F59E0B'], glyph: '#3B2A06' },
  work: { icon: Briefcase, tier: 0, accent: '#A5B4FC', fill: ['#818CF8', '#4F46E5'], glyph: '#FFFFFF' },
  business: { icon: Coins, tier: 0, accent: GOLD },
  property: { icon: KeyRound, tier: 0, accent: GOLD },
  org: { icon: Flag, tier: 0, accent: CYAN },
  job: { icon: BriefcaseBusiness, tier: 1, accent: TEXT },
  bank: { icon: Banknote, tier: 1, accent: TEXT },
  hall: { icon: Landmark, tier: 1, accent: TEXT },
  bus: { icon: Bus, tier: 1, accent: TEXT },
  market: { icon: Store, tier: 1, accent: TEXT },
  builder: { icon: Hammer, tier: 1, accent: TEXT },
  shop: { icon: ShoppingBag, tier: 2, accent: TEXT },
  cafe: { icon: Coffee, tier: 2, accent: TEXT },
  community: { icon: Users, tier: 2, accent: TEXT },
  hq: { icon: Flag, tier: 2, accent: TEXT },
};
const KINDS = Object.keys(LOOKS) as MarkerKind[];
const COLS = 4;
const SLOT = 128;

/** Generic marker for a building type (null: no icon, e.g. homes, factories, parks). */
export function serviceKind(b: BuildingDTO): MarkerKind | null {
  if (b.hq) return 'hq';
  switch (b.type) {
    case 'job_center':
      return 'job';
    case 'bank':
      return 'bank';
    case 'city_hall':
      return 'hall';
    case 'bus_station':
      return 'bus';
    case 'market':
      return 'market';
    case 'construction_center':
      return 'builder';
    case 'community_center':
      return 'community';
    case 'org_hq':
      return 'hq';
  }
  const def = getBuilding(b.type);
  if (def?.style === 'cafe') return 'cafe';
  if (def?.style === 'shop') return 'shop';
  return null;
}

export interface Personal {
  userId: number | null;
  orgId: number | null;
  homeId: number | null;
  workIds: number[];
  workTypes: string[];
}

/** The one marker a building shows: personal ones win over the service icon. */
export function markerFor(b: BuildingDTO, p: Personal, workId: number | null): MarkerKind | null {
  if (b.id === p.homeId) return 'home';
  if (b.id === workId) return 'work';
  if (b.owner.type === 'org' && p.orgId !== null && b.owner.id === p.orgId) return 'org';
  if (b.owner.type === 'user' && p.userId !== null && b.owner.id === p.userId) return getBuilding(b.type)?.category === 'residential' ? 'property' : 'business';
  return b.status === 'active' ? serviceKind(b) : null;
}

/**
 * SVG markup of a lucide icon, built from the icon's own node data (the element its component renders carries
 * it), so no React rendering is needed outside the React tree. Null if the data is not there.
 */
function svgOf(icon: LucideIcon, color: string): string | null {
  const render = (icon as unknown as { render?: (p: object, r: null) => { props?: { icon?: LucideIconData } } }).render;
  const data = typeof render === 'function' ? render({}, null)?.props?.icon : undefined;
  if (!data?.node) return null;
  const esc = (v: unknown) => String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  const el = (n: LucideIconNode): string => {
    const [tag, attrs, children] = n as [string, Record<string, unknown>, LucideIconNode[]?];
    const a = Object.entries(attrs)
      .filter(([k]) => k !== 'key')
      .map(([k, v]) => ` ${k}="${esc(v)}"`)
      .join('');
    return `<${tag}${a}>${(children ?? []).map(el).join('')}</${tag}>`;
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="${esc(color)}" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round">${data.node.map(el).join('')}</svg>`;
}

/** Atlas: one 128 px slot per kind — a glass disc (personal ones with a pin tail) and the glyph. */
function buildAtlas(): THREE.CanvasTexture {
  const rows = Math.ceil(KINDS.length / COLS);
  const c = document.createElement('canvas');
  c.width = SLOT * COLS;
  c.height = SLOT * rows;
  const g = c.getContext('2d')!;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.NoColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = 1;
  KINDS.forEach((k, i) => {
    const L = LOOKS[k];
    const ox = (i % COLS) * SLOT;
    const oy = Math.floor(i / COLS) * SLOT;
    const personal = L.tier === 0;
    const cx = ox + SLOT / 2;
    const r = personal ? 46 : 40;
    const cy = oy + (personal ? 52 : SLOT - r - 10);
    g.save();
    g.shadowColor = 'rgba(0,0,0,0.45)';
    g.shadowBlur = 10;
    g.shadowOffsetY = 3;
    g.beginPath();
    if (personal) {
      // pin: disc with a tail pointing at the building
      g.moveTo(cx - 16, cy + r - 6);
      g.lineTo(cx, oy + SLOT - 4);
      g.lineTo(cx + 16, cy + r - 6);
      g.closePath();
    }
    g.moveTo(cx + r, cy);
    g.arc(cx, cy, r, 0, Math.PI * 2);
    const grad = g.createLinearGradient(0, cy - r, 0, cy + r);
    if (L.fill) {
      grad.addColorStop(0, L.fill[0]);
      grad.addColorStop(1, L.fill[1]);
    } else {
      grad.addColorStop(0, 'rgba(37,46,66,0.94)');
      grad.addColorStop(1, 'rgba(28,35,51,0.94)');
    }
    g.fillStyle = grad;
    g.fill();
    g.restore();
    // ring + inner top highlight (the glass look of the UI)
    g.beginPath();
    g.arc(cx, cy, r - 2, 0, Math.PI * 2);
    g.lineWidth = personal ? 5 : 2.5;
    g.strokeStyle = personal ? L.accent : 'rgba(255,255,255,0.22)';
    g.stroke();
    g.beginPath();
    g.arc(cx, cy, r - 7, Math.PI * 1.15, Math.PI * 1.85);
    g.lineWidth = 2;
    g.strokeStyle = 'rgba(255,255,255,0.18)';
    g.stroke();
    const svg = svgOf(L.icon, L.glyph ?? (personal ? L.accent : 'rgba(241,245,249,0.92)'));
    if (!svg) return;
    const img = new Image();
    img.onload = () => {
      const s = personal ? 54 : 46;
      g.drawImage(img, cx - s / 2, cy - s / 2, s, s);
      tex.needsUpdate = true;
    };
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
  tex.needsUpdate = true;
  return tex;
}

const VERT = /* glsl */ `
attribute vec3 iCenter;
attribute vec2 iSlot;
attribute vec2 iSize;
uniform float uPx;
uniform vec3 uFade;
uniform float uTime;
uniform float uRows;
varying vec2 vUv;
varying float vA;
void main() {
  float tier = iSize.y;
  float a = tier < 0.5 ? uFade.x : (tier < 1.5 ? uFade.y : uFade.z);
  vec4 mv = modelViewMatrix * vec4(iCenter, 1.0);
  float s = iSize.x * uPx * (0.7 + 0.3 * a);
  mv.xy += position.xy * s;
  if (tier < 0.5) mv.y += sin(uTime * 2.2 + iCenter.x * 1.7 + iCenter.z) * 3.0 * uPx;
  gl_Position = projectionMatrix * mv;
  vUv = vec2((iSlot.x + uv.x) / ${COLS}.0, 1.0 - (iSlot.y + 1.0 - uv.y) / uRows);
  vA = a;
}`;
const FRAG = /* glsl */ `
uniform sampler2D map;
varying vec2 vUv;
varying float vA;
void main() {
  vec4 c = texture2D(map, vUv);
  float a = c.a * vA;
  if (a < 0.02) discard;
  gl_FragColor = vec4(c.rgb, a);
}`;

/** On-screen marker height in CSS px per tier. */
const PX: Record<Tier, number> = { 0: 58, 1: 46, 2: 40 };

export interface MarkerSource {
  dto: BuildingDTO;
  box: THREE.Box3;
}

export class Markers {
  readonly mesh: THREE.Mesh;
  private geo = new THREE.InstancedBufferGeometry();
  private mat: THREE.ShaderMaterial;
  private tex: THREE.CanvasTexture;
  /** Screen-space hit list (world anchor + building id) for taps. */
  private placed: { x: number; y: number; z: number; id: number; tier: Tier }[] = [];
  private fade = new THREE.Vector3(1, 1, 1);

  constructor() {
    this.tex = buildAtlas();
    const quad = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
    this.geo.setIndex(quad.index);
    this.geo.setAttribute('position', quad.attributes.position!);
    this.geo.setAttribute('uv', quad.attributes.uv!);
    this.allocate(256);
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { map: { value: this.tex }, uPx: { value: 0.02 }, uFade: { value: this.fade }, uTime: { value: 0 }, uRows: { value: Math.ceil(KINDS.length / COLS) } },
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
  }

  /** Rebuilds the instances (on chunk load/unload or when personal data changes). */
  rebuild(sources: Iterable<MarkerSource>, p: Personal, showServices: boolean) {
    const items: { x: number; y: number; z: number; kind: MarkerKind; id: number; tier: Tier }[] = [];
    const all = [...sources];
    // my work: the first candidate that is still a workplace of my profession (unknown buildings are trusted)
    let workId: number | null = null;
    for (const id of p.workIds) {
      const b = all.find((s) => s.dto.id === id);
      if (!b || p.workTypes.includes(b.dto.type)) {
        workId = id;
        break;
      }
    }
    for (const s of all) {
      const kind = markerFor(s.dto, p, workId);
      if (!kind) continue;
      const tier = LOOKS[kind].tier;
      if (tier > 0 && !showServices) continue;
      const c = s.box.getCenter(new THREE.Vector3());
      items.push({ x: c.x, y: s.box.max.y + (tier === 0 ? 0.3 : 0.2), z: c.z, kind, id: s.dto.id, tier });
    }
    // fixed iso camera looks from +x+z: draw far ones first, personal markers on top
    items.sort((a, b) => (a.tier === 0 ? 1e6 : 0) - (b.tier === 0 ? 1e6 : 0) || a.x + a.z - (b.x + b.z));
    if (items.length > this.capacity) this.allocate(Math.ceil(items.length / 256) * 256);
    const center = this.geo.getAttribute('iCenter') as THREE.InstancedBufferAttribute;
    const slot = this.geo.getAttribute('iSlot') as THREE.InstancedBufferAttribute;
    const size = this.geo.getAttribute('iSize') as THREE.InstancedBufferAttribute;
    items.forEach((m, i) => {
      center.setXYZ(i, m.x, m.y, m.z);
      const k = KINDS.indexOf(m.kind);
      slot.setXY(i, k % COLS, Math.floor(k / COLS));
      size.setXY(i, PX[m.tier], m.tier);
    });
    for (const a of [center, slot, size]) a.needsUpdate = true;
    this.geo.instanceCount = items.length;
    this.placed = items.map(({ x, y, z, id, tier }) => ({ x, y, z, id, tier }));
  }

  /** Fixed-size instance buffers, reused across rebuilds (grown only if a view ever holds more markers). */
  private capacity = 0;
  private allocate(n: number) {
    for (const k of ['iCenter', 'iSlot', 'iSize']) if (this.geo.getAttribute(k)) this.geo.deleteAttribute(k);
    this.geo.setAttribute('iCenter', new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('iSlot', new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('iSize', new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2).setUsage(THREE.DynamicDrawUsage));
    this.geo.instanceCount = 0;
    this.capacity = n;
  }

  /** Per frame: world units per CSS pixel, zoom (visible height in tiles) and time. */
  update(worldPerPx: number, view: number, t: number, minorAllowed: boolean) {
    const u = this.mat.uniforms;
    u.uPx!.value = worldPerPx;
    u.uTime!.value = t / 1000;
    const ss = (a: number, b: number, x: number) => {
      const k = Math.min(1, Math.max(0, (x - a) / (b - a)));
      return k * k * (3 - 2 * k);
    };
    this.fade.set(1, 1 - ss(34, 44, view), minorAllowed ? 1 - ss(22, 28, view) : 0);
  }

  /** Building id of the marker under a screen point, if any (personal markers win). */
  hit(sx: number, sy: number, camera: THREE.Camera, rect: DOMRect): number | null {
    const v = new THREE.Vector3();
    let best: { d: number; id: number } | null = null;
    const fades = [this.fade.x, this.fade.y, this.fade.z];
    for (const m of this.placed) {
      if (fades[m.tier]! < 0.3) continue;
      v.set(m.x, m.y, m.z).project(camera);
      const px = rect.left + ((v.x + 1) / 2) * rect.width;
      const py = rect.top + ((1 - v.y) / 2) * rect.height;
      const h = PX[m.tier];
      // the disc sits above its anchor (higher on a pin), see buildAtlas
      const d = Math.hypot(sx - px, sy - (py - h * (m.tier === 0 ? 0.59 : 0.39)));
      if (d < h * 0.42 && (!best || d - (m.tier === 0 ? 8 : 0) < best.d)) best = { d, id: m.id };
    }
    return best?.id ?? null;
  }

  dispose() {
    this.geo.dispose();
    this.mat.dispose();
    this.tex.dispose();
  }
}
