/**
 * The 3D world (Three.js). Server data in, pixels out: the client only renders and sends intents — positions,
 * trips and buildings always come from the API. Static geometry is batched per chunk; characters and cars are
 * animated client-side for ambience only.
 */
import * as THREE from 'three';
import { gameClock, pointAlong, weatherAt, type Weather } from '@parallel/game-engine';
import { BLOCK_SIZE, BLOCK_START, CHUNK_SIZE, DEFAULT_APPEARANCE, GRID_PERIOD, RT_STREET_SPEED, Tile, WORLD_SEED, chunkKey, getProfession, pathPos, type Appearance, type ChunkDTO, type ChunkStatus, type PresenceDTO, type RtMember, type ServerMsg, type TripDTO, type WorldMetaDTO } from '@parallel/shared';
import { FLAT_DECOR, chunkBiome, chunkDecor, generateChunk, novaBlockAt, resolveTile, roadEndsAt, type DecorItem, type WorldObject } from '@parallel/world-generator';
import { get, serverNow } from '../lib/api';
import { refreshMe } from '../lib/hooks';
import i18n from '../lib/i18n';
import { bus, useStore } from '../lib/store';
import { EMOTE_ICON } from '../screens/interior';
import { NPC_LOOKS } from './looks';
import { Markers, type Personal } from './markers';
import { buildChunk, isAlongX, type ChunkMeta, type Materials } from './three/chunk';
import { Crowd, crowdLook, makeCharacter, pose, restyle, type Character, type CrowdLook, type CrowdPose } from './three/character';
import { getSeason, placeHorses, placeRide, seasonFor, setFacadeDetail, setSeason, vehicle, type Horses, type Ride, type Season } from './three/models';
import { patchLitMaterial, patchVertexEmissive, poolTexture, windowShare, type NightUniforms } from './three/nightglow';
import { GREEN, YELLOW, beforeCrosswalk, bikeGeo, BIKE_VARIANTS, signals, stopLineAhead, updateSignals } from './three/street';
import { TUNNEL_RUN } from './three/tunnels';
import { cityIcons, getPref, lowerLevel, perfOverlay, rememberAuto, resolveQuality, type Quality, type QualityLevel } from './quality';

export interface PerfStats {
  fps: number;
  frameMs: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  heapMB: number | null;
  worldReadyMs: number | null;
  chunks: number;
  quality: QualityLevel;
  pixelRatio: number;
}

const DEV_HOUR = import.meta.env.DEV ? Number(new URLSearchParams(location.search).get('hour') ?? 'x') : NaN;
const DEV_WEATHER = import.meta.env.DEV ? new URLSearchParams(location.search).get('weather') : null;
const DEV_SEASON = import.meta.env.DEV ? new URLSearchParams(location.search).get('season') : null;
/** Visible world height in tiles (orthographic zoom). */
const MIN_VIEW = 7;
const MAX_VIEW = 56;
/** True isometric angle: elevation atan(1/√2) ≈ 35.26°, azimuth 45°. */
const ELEV = Math.atan(1 / Math.SQRT2);
const AZIM = THREE.MathUtils.degToRad(45);
const CAM_DIST = 120;

/**
 * X-ray silhouettes: players (you in cyan, others in violet) stay visible behind tall buildings. A ghost copy of
 * each body part draws only where something nearer already covers it (depthFunc GreaterDepth), additively, before
 * the character itself (renderOrder), so the character never tints itself.
 */
const ghostMat = (color: string) =>
  new THREE.MeshBasicMaterial({ color, blending: THREE.AdditiveBlending, opacity: 0.55, depthWrite: false, depthFunc: THREE.GreaterDepth, fog: false });
const GHOST_ME = ghostMat('#22d3ee');
const GHOST_OTHER = ghostMat('#8b5cf6');
const GHOST_PARTS = (ch: Character) => [ch.body, ch.legL, ch.legR, ch.armL, ch.armR];
function addGhost(ch: Character, mat: THREE.Material) {
  for (const m of GHOST_PARTS(ch)) {
    m.renderOrder = 6;
    const g = new THREE.Mesh(m.geometry, mat);
    g.renderOrder = 5;
    g.userData.ghost = true;
    m.add(g);
  }
}
function syncGhost(ch: Character) {
  for (const m of GHOST_PARTS(ch)) for (const g of m.children) if (g.userData.ghost) (g as THREE.Mesh).geometry = m.geometry;
}

interface Mover {
  obj: THREE.Object3D;
  ch?: Character;
  chunk: string;
  x: number;
  y: number;
  dx: number;
  dy: number;
  speed: number;
  bounds: [number, number];
  axis: 'x' | 'y';
  phase: number;
  /** Vehicles (cars, buses, bikes): speed control for signals, queues and bus stops. */
  veh?: Vehicle;
}

/** Ambient traffic state (decoration only; never a player). */
interface Vehicle {
  /** Current speed (tiles/s); `Mover.speed` is the cruise speed. */
  v: number;
  half: number;
  /** Lane centre on the cross axis, and the side (−1/+1) where the curb is. */
  lat: number;
  curb: number;
  /** Start of the chunk along the axis (stop lines are only honoured inside the chunk). */
  base: number;
  /** Everything driving in the same lane (for keeping distance). */
  group: Mover[];
  /** Buses: bus stop positions along this lane. */
  stops: number[] | null;
  dwell: number;
  served: number;
  /** 0..1: a bus pulling in to the curb at a stop. */
  pull: number;
  lights: THREE.Object3D | null;
}
/** Braking deceleration and acceleration of ambient traffic (tiles/s²). */
const BRAKE = 3.5;
const ACCEL = 1.6;

/** One ambient person drawn by the instanced crowd (decoration only: never a player, no name, no stats). */
interface Folk {
  chunk: string;
  look: CrowdLook;
  scale: number;
  /** Sidewalk walker: position, heading and walk phase come from its traffic Mover. */
  mover?: Mover;
  lastPhase: number;
  walk: number;
  /** Park visitor: own little state machine (updateParkLife). */
  v?: Visitor;
}

/** A park visitor: strolls between free tiles, pauses to watch the rides, queues, sits, or sells balloons. */
interface Visitor {
  zone: ParkZone;
  mode: 'walk' | 'pause' | 'queue' | 'sit' | 'sell';
  x: number;
  z: number;
  y: number;
  heading: number;
  phase: number;
  speed: number;
  timer: number;
  /** Walk target, and an optional second leg after it (into / out of the ride queue). */
  tx: number;
  tz: number;
  next: [number, number] | null;
  /** Join the queue on arrival. */
  toQueue: boolean;
  /** Balloon colour held in hand (-1 = none). */
  balloon: number;
  /** Rank 0..1: at quiet hours only visitors with a low rank stay in the park. */
  rank: number;
}

/** A park block (kind 'park'): walkable tiles, things to look at, an optional ride queue. */
interface ParkZone {
  chunk: string;
  x0: number;
  z0: number;
  /** BLOCK_SIZE² cells, 1 = free to walk (no building, tree, bench or water). */
  free: Uint8Array;
  /** Cells on a park path (visitors prefer to stroll along them). */
  path: Uint8Array;
  cells: number[];
  pathCells: number[];
  sights: [number, number][];
  queue: { x: number; z: number; y: number; exitZ: number; max: number; members: Visitor[]; timer: number } | null;
}

interface PlayerView {
  ch: Character;
  label: HTMLDivElement;
  trip: TripDTO | null;
  x: number;
  y: number;
  heading: number;
  phase: number;
  /** Time the character materialized after a teleport (scale-in animation). */
  appearAt?: number;
  /** Live streets: the walk the street server announced (server time), instead of polled positions. */
  live?: { path: [number, number][]; t0: number };
  /** A quick message or emote shown above the head until `until` (performance.now()). */
  bubble?: { el: HTMLSpanElement; until: number };
}

/** A teleport flash: light column + expanding ground ring, fading out. */
interface TeleportFx {
  group: THREE.Group;
  t0: number;
}
const TP_MS = 750;
/** Characters further than this from their last known spot are treated as teleported. */
const TP_JUMP = 1.6;

const lerp = THREE.MathUtils.lerp;
const smooth = (t: number) => t * t * (3 - 2 * t);

const GROUND_DAY = new THREE.Color('#6f7d52');
const GROUND_GOLD = new THREE.Color('#9a6440');

function keyColor(hour: number, keys: [number, string][]): THREE.Color {
  for (let i = 1; i < keys.length; i++) {
    const [h1, c1] = keys[i]!;
    const [h0, c0] = keys[i - 1]!;
    if (hour <= h1) return new THREE.Color(c0).lerp(new THREE.Color(c1), smooth((hour - h0) / (h1 - h0 || 1)));
  }
  return new THREE.Color(keys[keys.length - 1]![1]);
}
const SKY: [number, string][] = [
  [0, '#141a3a'],
  [4.5, '#161d40'],
  [6, '#e9a7a0'],
  [7.5, '#9fd4f5'],
  [16.5, '#8ccdf5'],
  [18.2, '#f7a46c'],
  [19.1, '#d9839a'],
  [19.9, '#55498c'],
  [21, '#18204a'],
  [24, '#141a3a'],
];
const SUN: [number, string][] = [
  [0, '#7f95d6'],
  [5, '#7f95d6'],
  [6.5, '#ffb38a'],
  [8, '#fff3e0'],
  [16.5, '#fff1db'],
  [17.6, '#ffc489'],
  [18.8, '#ff8a45'],
  [20.1, '#8a86d6'],
  [24, '#7f95d6'],
];

export class World3D {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 1, 400);
  private sun = new THREE.DirectionalLight('#ffffff', 2.4);
  private hemi = new THREE.HemisphereLight('#bfe3ff', '#6b7a4a', 1.1);
  private mats: Materials;
  private charMat: THREE.MeshStandardMaterial;
  private carMats: { solid: THREE.Material; lit: THREE.MeshStandardMaterial };
  private target = new THREE.Vector3(32, 0, 32);
  private camLast = new THREE.Vector3(1e9, 0, 1e9);
  private camSent = 0;
  private view = 20;
  private tween: { from: THREE.Vector3; to: THREE.Vector3; t0: number; dur: number } | null = null;
  private meta: WorldMetaDTO | null = null;
  private statuses = new Map<string, ChunkStatus>();
  private chunks = new Map<string, ChunkMeta>();
  private loading = new Set<string>();
  private buildQueue: ChunkDTO[] = [];
  private version = 0;
  private movers: Mover[] = [];
  private players = new Map<string, PlayerView>();
  private me: PlayerView | null = null;
  private tpFx: TeleportFx[] = [];
  private tpMats: { beam: THREE.MeshBasicMaterial; ring: THREE.MeshBasicMaterial; beamGeo: THREE.CylinderGeometry; ringGeo: THREE.RingGeometry } | null = null;
  private selection: THREE.Mesh;
  private selT = 0;
  private weather: Weather | null = null;
  private lampsOn = -1;
  /** Night-glow shader uniforms of the chunk lit material (windows, signs, lamp heads). */
  private night!: NightUniforms;
  private rainCanvas: HTMLCanvasElement;
  private drops: { x: number; y: number; s: number }[] = [];
  private labels: HTMLDivElement;
  private raycaster = new THREE.Raycaster();
  private aspect = 1;
  private ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private pointers = new Map<number, { x: number; y: number }>();
  private downAt = { x: 0, y: 0, t: 0 };
  private moved = false;
  private pinch = 0;
  private followMe = true;
  private lastPresence = 0;
  private lastUpdates = 0;
  private lastVisible = 0;
  private flash = 0;
  private raf = 0;
  private last = performance.now();
  private disposed = false;
  private quality: Quality;
  private shadows: boolean;
  private perfEl: HTMLDivElement | null = null;
  private fpsWin = { frames: 0, t0: 0, work: 0 };
  private slowWindows = 0;
  private startedAt = performance.now();
  stats: PerfStats;
  private carGeos: [THREE.BufferGeometry, THREE.BufferGeometry][] = [];
  private markers = new Markers();
  private markersDirty = true;
  private markersKey = '';
  private workIds: number[] = [];
  private offs: (() => void)[] = [];
  private walkRing: { mesh: THREE.Mesh; t0: number } | null = null;
  private walkFrom: { x: number; y: number } | null = null;
  private myWalk: { path: [number, number][]; t0: number } | null = null;
  /** Connected to the street server: my id there and the offset from local to server time. */
  private street: { you: string; off: number } | null = null;

  constructor(
    private host: HTMLElement,
    private opts: { onDowngrade?: (l: QualityLevel) => void } = {},
  ) {
    this.quality = resolveQuality();
    const q = this.quality;
    this.shadows = q.shadows;
    this.stats = { fps: 0, frameMs: 0, drawCalls: 0, triangles: 0, geometries: 0, textures: 0, heapMB: null, worldReadyMs: null, chunks: 0, quality: q.level, pixelRatio: q.pixelRatio };
    document.documentElement.classList.toggle('q-low', q.level === 'low');
    this.renderer = new THREE.WebGLRenderer({ antialias: q.antialias, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    this.renderer.setPixelRatio(q.pixelRatio);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = this.shadows;
    this.renderer.shadowMap.type = q.softShadows ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.touchAction = 'none';
    host.appendChild(this.renderer.domElement);

    this.rainCanvas = document.createElement('canvas');
    Object.assign(this.rainCanvas.style, { position: 'absolute', inset: '0', pointerEvents: 'none', width: '100%', height: '100%' });
    host.appendChild(this.rainCanvas);
    this.labels = document.createElement('div');
    Object.assign(this.labels.style, { position: 'absolute', inset: '0', pointerEvents: 'none', overflow: 'hidden' });
    host.appendChild(this.labels);
    if (perfOverlay()) {
      this.perfEl = document.createElement('div');
      this.perfEl.className = 'perf-hud';
      host.appendChild(this.perfEl);
    }

    const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.85, metalness: 0, ...o });
    this.mats = {
      // chunk geometry keeps only faces the fixed camera sees (Builder.cull), so shadows are cast from both sides
      solid: std({ shadowSide: THREE.DoubleSide }),
      ground: std({ roughness: 1 }),
      lit: std({ roughness: 0.25, metalness: 0.1, emissive: new THREE.Color('#ffc977'), emissiveIntensity: 0 }),
      glass: std({ transparent: true, opacity: 0.55, roughness: 0.1, depthWrite: false }),
      water: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.08, metalness: 0.25, transparent: true, opacity: 0.88 }),
      glow: new THREE.MeshBasicMaterial({ map: poolTexture(), vertexColors: true, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, visible: q.lightPools }),
      marker: new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, emissive: new THREE.Color('#1c7a4f'), emissiveIntensity: 0.6, roughness: 0.4 }),
    };
    this.charMat = std({ roughness: 0.75 });
    this.carMats = { solid: std({ roughness: 0.35, metalness: 0.15 }), lit: std({ emissive: new THREE.Color('#fff1c4'), emissiveIntensity: 0 }) };
    this.night = patchLitMaterial(this.mats.lit as THREE.MeshStandardMaterial);
    patchVertexEmissive(this.carMats.lit);
    setFacadeDetail(q.facadeDetail);

    this.scene.add(this.hemi);
    this.sun.castShadow = this.shadows;
    this.sun.shadow.mapSize.set(q.shadowMap, q.shadowMap);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.03;
    this.sun.shadow.radius = 3;
    this.scene.add(this.sun, this.sun.target);
    this.scene.fog = new THREE.Fog('#8ccdf5', 40, 110);
    // a deep "bed" under everything hides seams between chunks and shows through water
    const bed = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), new THREE.MeshStandardMaterial({ color: '#3d6f7e', roughness: 1 }));
    bed.rotation.x = -Math.PI / 2;
    bed.position.y = -0.36;
    this.scene.add(bed);
    this.selection = this.makeSelection();
    this.scene.add(this.selection);
    this.scene.add(this.markers.mesh);

    this.carGeos = [
      ...Array.from({ length: 8 }, (_, i) => vehicle(i % 4 === 3 ? 'van' : 'car', i)),
      vehicle('bus', 0),
    ];

    setSeason((DEV_SEASON as Season | null) ?? seasonFor(serverNow()));
    this.resize();
    const ro = new ResizeObserver(() => this.resize());
    ro.observe(host);
    this.offs.push(() => ro.disconnect());
    this.setupInput();
    this.setupBus();
    void this.loadMeta();
    (window as unknown as { __perf: PerfStats }).__perf = this.stats;
    if (import.meta.env.DEV) (window as unknown as { __world: World3D }).__world = this;
    this.raf = requestAnimationFrame(this.frame);
  }

  // ---------------------------------------------------------------- lifecycle
  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.offs.forEach((f) => f());
    for (const k of [...this.chunks.keys()]) this.destroyChunk(k);
    this.markers.dispose();
    this.renderer.dispose();
    this.host.replaceChildren();
  }

  private resize() {
    const w = this.host.clientWidth || 1;
    const h = this.host.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = `${w}px`;
    this.renderer.domElement.style.height = `${h}px`;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.rainCanvas.width = w * dpr;
    this.rainCanvas.height = h * dpr;
    this.aspect = w / h;
    this.updateCamera();
  }

  private setupBus() {
    const focus = (e: Event) => {
      const d = (e as CustomEvent<{ x: number; y: number; follow?: boolean }>).detail;
      this.centerOn(d.x, d.y, true);
      this.followMe = !!d.follow;
    };
    const refresh = (e: Event) => {
      const keys = (e as CustomEvent<string[] | undefined>).detail;
      void this.reloadChunks(keys ?? [...this.chunks.keys()]);
    };
    const follow = () => {
      this.followMe = true;
    };
    const markers = () => {
      this.markersDirty = true;
    };
    const street = (e: Event) => this.onStreet((e as CustomEvent<ServerMsg>).detail);
    bus.addEventListener('street', street);
    this.offs.push(() => bus.removeEventListener('street', street));
    bus.addEventListener('markers', markers);
    bus.addEventListener('focus', focus);
    bus.addEventListener('follow', follow);
    bus.addEventListener('refresh-chunks', refresh);
    this.offs.push(() => {
      bus.removeEventListener('focus', focus);
      bus.removeEventListener('follow', follow);
      bus.removeEventListener('refresh-chunks', refresh);
      bus.removeEventListener('markers', markers);
    });
  }

  // ---------------------------------------------------------------- camera
  private updateCamera() {
    const off = new THREE.Vector3(Math.sin(AZIM) * Math.cos(ELEV), Math.sin(ELEV), Math.cos(AZIM) * Math.cos(ELEV)).multiplyScalar(CAM_DIST);
    this.camera.position.copy(this.target).add(off);
    this.camera.lookAt(this.target);
    // portrait phones see the same width of city as a landscape view of the same height would
    const vh = this.aspect < 1 ? this.view : this.view * 0.8;
    this.camera.top = vh / 2;
    this.camera.bottom = -vh / 2;
    this.camera.left = (-vh * this.aspect) / 2;
    this.camera.right = (vh * this.aspect) / 2;
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
    if (this.scene.fog instanceof THREE.Fog) {
      // ortho: depth grows toward the top of the screen, so haze builds up in the distance only
      this.scene.fog.near = CAM_DIST + vh * 0.6;
      this.scene.fog.far = CAM_DIST + vh * 3.2;
    }
    // shadow frustum follows the view
    const s = Math.max(12, vh * (0.9 + 0.5 * Math.max(1, this.aspect)));
    const cam = this.sun.shadow.camera;
    cam.left = -s;
    cam.right = s;
    cam.top = s;
    cam.bottom = -s;
    cam.near = 1;
    cam.far = 160;
    cam.updateProjectionMatrix();
  }

  private groundAt(sx: number, sy: number, out = new THREE.Vector3()): THREE.Vector3 | null {
    const r = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((sx - r.left) / r.width) * 2 - 1, -((sy - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    return this.raycaster.ray.intersectPlane(this.ground, out);
  }

  private centerOn(x: number, y: number, smoothly: boolean) {
    const to = new THREE.Vector3(x + 0.5, 0, y + 0.5);
    if (smoothly) this.tween = { from: this.target.clone(), to, t0: performance.now(), dur: 550 };
    else {
      this.target.copy(to);
      this.updateCamera();
    }
  }

  private zoomAt(f: number, sx: number, sy: number) {
    const before = this.groundAt(sx, sy);
    this.view = THREE.MathUtils.clamp(this.view / f, MIN_VIEW, MAX_VIEW);
    this.updateCamera();
    const after = this.groundAt(sx, sy);
    if (before && after) {
      this.target.add(before.sub(after));
      this.updateCamera();
    }
  }

  // ---------------------------------------------------------------- input
  private setupInput() {
    const el = this.renderer.domElement;
    const down = (e: PointerEvent) => {
      el.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pointers.size === 1) {
        this.downAt = { x: e.clientX, y: e.clientY, t: performance.now() };
        this.moved = false;
      }
      this.pinch = 0;
      this.tween = null;
    };
    const move = (e: PointerEvent) => {
      const prev = this.pointers.get(e.pointerId);
      if (!prev) return;
      const cur = { x: e.clientX, y: e.clientY };
      if (this.pointers.size >= 2) {
        this.pointers.set(e.pointerId, cur);
        const [a, b] = [...this.pointers.values()];
        const d = Math.hypot(a!.x - b!.x, a!.y - b!.y);
        if (this.pinch > 0) this.zoomAt(d / this.pinch, (a!.x + b!.x) / 2, (a!.y + b!.y) / 2);
        this.pinch = d;
        this.moved = true;
        this.followMe = false;
        return;
      }
      if (!this.moved && Math.hypot(cur.x - this.downAt.x, cur.y - this.downAt.y) > 8) this.moved = true;
      if (this.moved) {
        const p0 = this.groundAt(prev.x, prev.y);
        const p1 = this.groundAt(cur.x, cur.y);
        if (p0 && p1) {
          this.target.add(p0.sub(p1));
          this.updateCamera();
        }
        this.followMe = false;
      }
      this.pointers.set(e.pointerId, cur);
    };
    const up = (e: PointerEvent) => {
      const wasSingle = this.pointers.size === 1;
      this.pointers.delete(e.pointerId);
      this.pinch = 0;
      if (wasSingle && !this.moved && performance.now() - this.downAt.t < 600) this.tap(e.clientX, e.clientY);
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      this.zoomAt(e.deltaY > 0 ? 0.9 : 1.1, e.clientX, e.clientY);
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', wheel, { passive: false });
    this.offs.push(() => {
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      el.removeEventListener('wheel', wheel);
    });
  }

  /** Candidate buildings for the "my work" marker, best first (active shift, last workplace, nearest one). */
  setWork(ids: number[]) {
    this.workIds = ids;
  }

  /** Personal markers depend on the player's home, organization, profession and workplace. */
  private updateMarkers(t: number) {
    const me = useStore.getState().me;
    const p: Personal = {
      userId: me?.user.id ?? null,
      orgId: me?.profile?.orgId ?? null,
      homeId: me?.profile?.homeBuildingId ?? null,
      workIds: this.workIds,
      workTypes: me?.profile?.profession ? (getProfession(me.profile.profession)?.workplaces ?? []) : [],
    };
    const key = JSON.stringify(p);
    if (key !== this.markersKey) {
      this.markersKey = key;
      this.markersDirty = true;
    }
    if (this.markersDirty) {
      this.markersDirty = false;
      this.markers.rebuild([...this.chunks.values()].flatMap((c) => c.buildings), p, cityIcons());
    }
    this.markers.update((this.camera.top - this.camera.bottom) / (this.host.clientHeight || 1), this.view, t, this.quality.level !== 'low');
  }

  /** Nearest hit among players, buildings and plots under the finger; else the tile (territory info). */
  private tap(sx: number, sy: number) {
    const r = this.renderer.domElement.getBoundingClientRect();
    // a floating building icon is the easiest thing to hit
    const marked = this.markers.hit(sx, sy, this.camera, r);
    if (marked !== null) {
      for (const c of this.chunks.values()) {
        const bd = c.buildings.find((b) => b.dto.id === marked);
        if (bd) this.select(bd.box);
      }
      return useStore.getState().open({ kind: 'building', id: marked });
    }
    this.raycaster.setFromCamera(new THREE.Vector2(((sx - r.left) / r.width) * 2 - 1, -((sy - r.top) / r.height) * 2 + 1), this.camera);
    const ray = this.raycaster.ray;
    const hit = new THREE.Vector3();
    let best: { d: number; act: () => void } | null = null;
    const consider = (box: THREE.Box3, act: () => void, bias = 0) => {
      if (!ray.intersectBox(box, hit)) return;
      const d = hit.distanceTo(ray.origin) - bias;
      if (!best || d < best.d) best = { d, act };
    };
    for (const [id, pv] of this.players) {
      const b = new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(pv.x, 0.35, pv.y), new THREE.Vector3(0.6, 0.8, 0.6));
      consider(b, () => useStore.getState().open({ kind: 'player', publicId: id }), 1.5);
    }
    for (const c of this.chunks.values()) {
      for (const bd of c.buildings)
        consider(bd.box, () => {
          this.select(bd.box);
          useStore.getState().open({ kind: 'building', id: bd.dto.id });
        });
      for (const pl of c.plots) consider(pl.box, () => useStore.getState().open({ kind: 'plot', id: pl.id }), 0.5);
    }
    const found = best as { d: number; act: () => void } | null;
    if (found) return found.act();
    this.selection.visible = false;
    const g = this.groundAt(sx, sy);
    if (!g) return;
    const cx = Math.floor(g.x / CHUNK_SIZE);
    const cy = Math.floor(g.z / CHUNK_SIZE);
    if (this.statusOf(cx, cy) !== 'developed') return useStore.getState().open({ kind: 'screen', screen: 'territory', param: `${cx}:${cy}` });
    // a street tile: walk there (StreetLive sends it to the street server, or offers a teleport when too far)
    const x = Math.floor(g.x);
    const y = Math.floor(g.z);
    const tile = resolveTile(WORLD_SEED, x, y, this.statusOf).tile;
    let open = tile !== Tile.WATER && tile !== Tile.DEEP_WATER;
    for (const c of this.chunks.values()) for (const b of c.buildings) if (x >= b.dto.x && x < b.dto.x + b.dto.w && y >= b.dto.y && y < b.dto.y + b.dto.d) open = false;
    if (open) this.walkMark(x, y);
    bus.dispatchEvent(new CustomEvent('ground', { detail: { x, y, open } }));
  }

  /** A short fading ring where the player tapped to walk. */
  private walkMark(x: number, y: number) {
    this.selection.visible = false;
    if (!this.walkRing) {
      const m = new THREE.Mesh(new THREE.RingGeometry(0.22, 0.34, 28), new THREE.MeshBasicMaterial({ color: '#67e8f9', transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
      m.rotation.x = -Math.PI / 2;
      m.renderOrder = 2;
      this.scene.add(m);
      this.walkRing = { mesh: m, t0: 0 };
    }
    this.walkRing.mesh.position.set(x + 0.5, 0.1, y + 0.5);
    this.walkRing.t0 = performance.now();
  }

  // ---------------------------------------------------------------- live streets
  /** Street server messages (relayed by StreetLive): people around appear, walk, talk and leave in real time. */
  private onStreet(m: ServerMsg) {
    switch (m.t) {
      case 'welcome':
        if (m.space !== 'street') return;
        this.street = { you: m.you, off: m.now - Date.now() };
        for (const x of m.members) this.liveMember(x);
        return;
      case 'player_join':
        return this.liveMember(m.m);
      case 'player_move':
      case 'player_update': {
        if (this.street && m.id === this.street.you) this.myWalk = { path: m.path, t0: m.t0 };
        else {
          const pv = this.players.get(m.id);
          if (pv?.live) pv.live = { path: m.path, t0: m.t0 };
        }
        return;
      }
      case 'player_leave': {
        const pv = this.players.get(m.id);
        if (pv?.live) this.dropPlayer(m.id, pv);
        return;
      }
      case 'chat_message':
        return this.say(m.id, i18n.t(`rt.quick.${m.q}`));
      case 'player_emote':
        this.say(m.id, EMOTE_ICON[m.e] ?? '✨');
        if (m.to) this.say(m.to, EMOTE_ICON[m.e] ?? '✨');
        return;
      case 'kick':
        // the connection is gone: back to polled positions
        this.street = null;
        this.myWalk = null;
        if (this.me) this.me.live = undefined;
        for (const [id, pv] of this.players) if (pv.live) this.dropPlayer(id, pv);
        this.lastPresence = 0;
        // the street server saved where I stopped: pick it up so I do not jump back to the old spot
        setTimeout(() => void refreshMe().catch(() => undefined), 800);
        return;
      default:
        return;
    }
  }

  private livePv(id: string): PlayerView | undefined {
    return this.street && id === this.street.you ? (this.me ?? undefined) : this.players.get(id);
  }

  private liveMember(x: RtMember) {
    if (this.street && x.id === this.street.you) {
      this.myWalk = { path: x.path, t0: x.t0 };
      return;
    }
    const pv = this.ensurePlayer(x.id, x.name, x.look ?? DEFAULT_APPEARANCE, false);
    const first = x.path[0];
    if (!pv.live && first) this.jumpTo(pv, first[0] + 0.5, first[1] + 0.5, false);
    pv.live = { path: x.path, t0: x.t0 };
    pv.trip = null;
  }

  private dropPlayer(id: string, pv: PlayerView) {
    this.scene.remove(pv.ch.root);
    pv.label.remove();
    this.players.delete(id);
  }

  /** A speech bubble (quick message or emote) above a player's name for a few seconds. */
  private say(id: string, text: string) {
    const pv = this.livePv(id);
    if (!pv) return;
    if (!pv.bubble) {
      const el = document.createElement('span');
      el.className = 'world-bubble';
      pv.label.appendChild(el);
      pv.bubble = { el, until: 0 };
    }
    pv.bubble.el.textContent = text;
    pv.bubble.el.style.display = '';
    pv.bubble.until = performance.now() + 6000;
  }

  private makeSelection() {
    const m = new THREE.Mesh(
      new THREE.RingGeometry(0.47, 0.5, 4, 1).rotateX(-Math.PI / 2).rotateY(Math.PI / 4),
      new THREE.MeshBasicMaterial({ color: '#a99bff', transparent: true, opacity: 0.9, depthWrite: false }),
    );
    m.visible = false;
    m.renderOrder = 5;
    return m;
  }

  private select(box: THREE.Box3) {
    const c = box.getCenter(new THREE.Vector3());
    const s = box.getSize(new THREE.Vector3());
    this.selection.position.set(c.x, 0.09, c.z);
    this.selection.scale.set(s.x * Math.SQRT2 * 1.02, 1, s.z * Math.SQRT2 * 1.02);
    this.selection.visible = true;
    this.selT = performance.now();
  }

  // ---------------------------------------------------------------- data
  private statusOf = (cx: number, cy: number): ChunkStatus => this.statuses.get(chunkKey(cx, cy)) ?? 'wild';

  private async loadMeta() {
    try {
      const m = await get<WorldMetaDTO>('/world/meta');
      if (this.disposed) return;
      this.meta = m;
      this.version = m.version;
      for (const c of m.chunks) this.statuses.set(chunkKey(c.cx, c.cy), c.status);
      const me = useStore.getState().me?.profile;
      this.centerOn(me ? me.location.x : 32, me ? me.location.y : 32, false);
      this.updateVisible(true);
    } catch {
      setTimeout(() => !this.disposed && void this.loadMeta(), 3000);
    }
  }

  private async fetchChunks(keys: string[]) {
    const out: ChunkDTO[] = [];
    for (let i = 0; i < keys.length; i += 16) {
      const r = await get<{ chunks: ChunkDTO[] }>(`/world/chunks?keys=${keys.slice(i, i + 16).join(',')}`);
      if (r) out.push(...r.chunks);
    }
    return out;
  }

  private async reloadChunks(keys: string[]) {
    const list = keys.filter((k) => this.chunks.has(k));
    if (!list.length) return;
    try {
      const dtos = await this.fetchChunks(list);
      // a territory that gains (or loses) streets moves the tunnels: rebuild the chunks around it too
      const moved = dtos.filter((d) => d.status !== this.statusOf(d.cx, d.cy)).map((d) => chunkKey(d.cx, d.cy));
      for (const d of dtos) {
        this.statuses.set(chunkKey(d.cx, d.cy), d.status);
        this.destroyChunk(chunkKey(d.cx, d.cy));
        this.buildQueue.push(d);
      }
      const around = this.neighbours(moved).filter((k) => !list.includes(k));
      if (around.length) void this.reloadChunks(around);
    } catch {
      /* retry on next poll */
    }
  }

  private neighbours(keys: string[]): string[] {
    const out = new Set<string>();
    for (const k of keys) {
      const [cx, cy] = k.split(':').map(Number);
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (i || j) out.add(chunkKey(cx! + i, cy! + j));
    }
    return [...out];
  }

  private visibleRange(margin: number) {
    const r = this.renderer.domElement.getBoundingClientRect();
    const pts = [
      [r.left, r.top],
      [r.right, r.top],
      [r.left, r.bottom],
      [r.right, r.bottom],
    ]
      .map(([x, y]) => this.groundAt(x!, y!))
      .filter((p): p is THREE.Vector3 => !!p);
    if (!pts.length) pts.push(this.target.clone());
    const xs = pts.map((p) => p.x);
    const zs = pts.map((p) => p.z);
    return {
      cx0: Math.floor(Math.min(...xs) / CHUNK_SIZE) - margin,
      cx1: Math.floor(Math.max(...xs) / CHUNK_SIZE) + margin,
      cy0: Math.floor(Math.min(...zs) / CHUNK_SIZE) - margin,
      cy1: Math.floor(Math.max(...zs) / CHUNK_SIZE) + margin,
    };
  }

  private updateVisible(force = false) {
    if (!this.meta) return;
    const now = performance.now();
    if (!force && now - this.lastVisible < 300) return;
    this.lastVisible = now;
    const r = this.visibleRange(0);
    const tc = { x: Math.floor(this.target.x / CHUNK_SIZE), y: Math.floor(this.target.z / CHUNK_SIZE) };
    const want: string[] = [];
    for (let cy = r.cy0; cy <= r.cy1; cy++) for (let cx = r.cx0; cx <= r.cx1; cx++) want.push(chunkKey(cx, cy));
    // nearest first
    want.sort((a, b) => {
      const [ax, ay] = a.split(':').map(Number);
      const [bx, by] = b.split(':').map(Number);
      return Math.hypot(ax! - tc.x, ay! - tc.y) - Math.hypot(bx! - tc.x, by! - tc.y);
    });
    const queued = new Set(this.buildQueue.map((d) => chunkKey(d.cx, d.cy)));
    const missing = want.filter((k) => !this.chunks.has(k) && !this.loading.has(k) && !queued.has(k)).slice(0, 12);
    if (missing.length) {
      for (const k of missing) this.loading.add(k);
      void this.fetchChunks(missing)
        .then((dtos) => {
          if (!this.disposed) this.buildQueue.push(...dtos);
        })
        .catch(() => undefined)
        .finally(() => missing.forEach((k) => this.loading.delete(k)));
    }
    const keep = this.visibleRange(1);
    for (const [k, c] of this.chunks) if (c.cx < keep.cx0 || c.cx > keep.cx1 || c.cy < keep.cy0 || c.cy > keep.cy1) this.destroyChunk(k);
  }

  /** At most one chunk per frame so building geometry never causes a visible hitch. */
  private drainQueue() {
    const d = this.buildQueue.shift();
    if (!d) return;
    const key = chunkKey(d.cx, d.cy);
    if (this.chunks.has(key)) return;
    this.statuses.set(key, d.status);
    const meta = buildChunk(d, this.statusOf, this.mats, { shadows: this.shadows, decor: this.quality.decor });
    this.scene.add(meta.group);
    this.chunks.set(key, meta);
    this.markersDirty = true;
    if (d.status === 'developed') this.spawnLife(meta);
  }

  private destroyChunk(key: string) {
    const c = this.chunks.get(key);
    if (!c) return;
    this.scene.remove(c.group);
    c.group.traverse((o) => {
      if (o instanceof THREE.Mesh && o.geometry !== undefined && !o.userData.shared && o.parent === c.group && !(o.userData.baseY !== undefined)) o.geometry.dispose();
    });
    // spinners carry their bulbs (and carousel horses) as child meshes: dispose both; instanced meshes free their buffers
    for (const sp of c.spinners)
      sp.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        if (o.parent !== c.group) o.geometry.dispose();
        if (o instanceof THREE.InstancedMesh) o.dispose();
      });
    this.dropParkLife(key);
    this.chunks.delete(key);
    this.markersDirty = true;
    this.movers = this.movers.filter((m) => {
      if (m.chunk !== key) return true;
      this.scene.remove(m.obj);
      return false;
    });
  }

  // ---------------------------------------------------------------- ambient life (purely visual)
  private spawnLife(c: ChunkMeta) {
    let seed = (c.cx * 73856093) ^ (c.cy * 19349663);
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)]!;
    const q = this.quality;
    const shadow = this.shadows && q.crowdShadows;
    // roads that stop at the edge of the streets run into a tunnel: cars drive in (and come out of) the bore
    const tunnel = (x: number, y: number, dx: number, dy: number) => (roadEndsAt(WORLD_SEED, x, y, dx, dy, this.statusOf) ? TUNNEL_RUN : 0);
    const lanes = new Map<string, Mover[]>();
    /** Put a vehicle in a lane, keeping clear of the ones already there. */
    const drive = (obj: THREE.Object3D, alongX: boolean, r: { lane: number; line: number; a0: number; a1: number }, o: { speed: number; half: number; bike: boolean; bus: boolean; lights: THREE.Object3D | null }) => {
      const key = `${alongX ? 'x' : 'y'}:${r.line}:${o.bike ? 'b' : 'c'}`;
      let group = lanes.get(key);
      if (!group) lanes.set(key, (group = []));
      const dir = alongX ? (r.lane === 0 ? -1 : 1) : r.lane === 0 ? 1 : -1;
      let p = r.a0 + rnd() * CHUNK_SIZE;
      for (let k = 0; k < 4 && group.some((g) => Math.abs((alongX ? g.x : g.y) - p) < 1.3); k++) p = r.a0 + ((p - r.a0 + 2.1) % CHUNK_SIZE);
      const curb = r.lane === 0 ? -1 : 1;
      const lat = r.line + 0.5 + (o.bike ? curb * 0.33 : -curb * 0.1);
      const stops = o.bus ? c.stops.filter((s) => s.axis === (alongX ? 'x' : 'y') && s.line === r.line).map((s) => s.at) : null;
      const bounds: [number, number] = alongX ? [r.a0 - tunnel(r.a0, r.line, -1, 0), r.a1 + tunnel(r.a1 - 1, r.line, 1, 0)] : [r.a0 - tunnel(r.line, r.a0, 0, -1), r.a1 + tunnel(r.line, r.a1 - 1, 0, 1)];
      const m: Mover = {
        obj,
        chunk: c.key,
        x: alongX ? p : lat,
        y: alongX ? lat : p,
        dx: alongX ? dir : 0,
        dy: alongX ? 0 : dir,
        speed: o.speed,
        bounds,
        axis: alongX ? 'x' : 'y',
        phase: 0,
        veh: { v: o.speed, half: o.half, lat, curb, base: r.a0, group, stops, dwell: 0, served: NaN, pull: 0, lights: o.lights },
      };
      group.push(m);
      this.movers.push(m);
      this.scene.add(obj);
    };
    const laneX = (r: ChunkMeta['roadsX'][number]) => ({ lane: r.lane, line: r.y, a0: r.x0, a1: r.x1 });
    const laneY = (r: ChunkMeta['roadsY'][number]) => ({ lane: r.lane, line: r.x, a0: r.y0, a1: r.y1 });
    for (let i = 0; i < q.cars; i++) {
      const alongX = rnd() < 0.5 ? c.roadsX.length > 0 : c.roadsY.length === 0;
      const r = alongX ? (c.roadsX.length ? laneX(pick(c.roadsX)) : null) : c.roadsY.length ? laneY(pick(c.roadsY)) : null;
      if (!r) continue;
      const isBus = i < q.buses;
      const [g, l] = this.carGeos[isBus ? 8 : Math.floor(rnd() * 8)]!;
      const obj = new THREE.Group();
      const body = new THREE.Mesh(g, this.carMats.solid);
      body.castShadow = shadow;
      const lights = new THREE.Mesh(l, this.carMats.lit);
      lights.visible = false;
      obj.add(body, lights);
      drive(obj, alongX, r, { speed: isBus ? 1.3 : 1.7 + rnd() * 1.1, half: isBus ? 0.75 : 0.36, bike: false, bus: isBus, lights });
    }
    // cyclists ride the bike lanes of roads along X
    for (let i = 0; i < q.cyclists && c.roadsX.length; i++) {
      const mesh = new THREE.Mesh(bikeGeo(Math.floor(rnd() * BIKE_VARIANTS), true), this.charMat);
      mesh.castShadow = shadow;
      drive(mesh, true, laneX(pick(c.roadsX)), { speed: 0.9 + rnd() * 0.4, half: 0.22, bike: true, bus: false, lights: null });
    }
    // pedestrians keep to the building side of the sidewalk (furniture stands at the curb); some walk in pairs
    let walkers = q.walkers;
    while (walkers > 0 && c.walks.length) {
      const [x, y] = pick(c.walks);
      const axis = isAlongX(y) ? 'x' : 'y';
      const across = axis === 'x' ? y : x;
      const inner = ((across % 16) + 16) % 16 === 0 ? 0.12 : 0.62; // sidewalk offset 0 has the road on its + side
      const base = axis === 'x' ? c.cx * CHUNK_SIZE : c.cy * CHUNK_SIZE;
      const dir = rnd() < 0.5 ? 1 : -1;
      const speed = 0.45 + rnd() * 0.35;
      const along = (axis === 'x' ? x : y) + 0.3 + rnd() * 0.4;
      const n = walkers > 1 && rnd() < q.pairs ? 2 : 1;
      const lat0 = across + inner + (n === 2 ? 0.02 : rnd() * 0.22);
      for (let k = 0; k < n; k++) {
        // drawn by the instanced crowd (addFolk): the mover's object only carries position and heading
        const look = pick(NPC_LOOKS);
        const lat = lat0 + k * 0.22;
        const a = along + k * 0.06;
        const m: Mover = { obj: new THREE.Object3D(), chunk: c.key, x: axis === 'x' ? a : lat, y: axis === 'x' ? lat : a, dx: axis === 'x' ? dir : 0, dy: axis === 'y' ? dir : 0, speed, bounds: [base, base + CHUNK_SIZE], axis, phase: rnd() * 10 + k * 1.7 };
        this.movers.push(m);
        this.addFolk(c.key, look, 0.92, m);
      }
      walkers -= n;
    }
    this.spawnVisitors(c);
  }

  /**
   * Ambient traffic, once per frame and allocation-free: signals cycle on the server clock; vehicles brake for
   * red/yellow at stop lines and for whoever is ahead in their lane; buses pull in at stops; pedestrians wait
   * for green before crosswalks.
   */
  private updateMovers(dt: number, now: number) {
    updateSignals(now);
    const lightsOn = this.lampsOn > 0.02;
    for (const m of this.movers) {
      const alongX = m.axis === 'x';
      const d = alongX ? m.dx : m.dy;
      let p = alongX ? m.x : m.y;
      const sig = alongX ? signals.x : signals.y;
      const veh = m.veh;
      if (!veh) {
        const wait = sig !== GREEN && beforeCrosswalk(p, d);
        if (!wait) {
          p += d * m.speed * dt;
          m.phase += dt * 8 * m.speed * 1.4;
        }
        if (p < m.bounds[0]) p = m.bounds[1] - 0.01;
        if (p >= m.bounds[1]) p = m.bounds[0];
        if (alongX) m.x = p;
        else m.y = p;
        m.obj.position.set(m.x, 0.07, m.y);
        m.obj.rotation.y = Math.atan2(m.dx, m.dy);
        if (m.ch) pose(m.ch, m.phase, wait ? 0 : 1);
        continue;
      }
      let limit = m.speed;
      if (sig !== GREEN) {
        const dist = stopLineAhead(p + d * veh.half, d, veh.base, CHUNK_SIZE) - 0.15;
        // on yellow, only stop if it can be done comfortably
        if (dist < 8 && (sig !== YELLOW || dist > (veh.v * veh.v) / (2 * BRAKE))) limit = Math.min(limit, Math.sqrt(2 * BRAKE * Math.max(0, dist)));
      }
      for (const o of veh.group) {
        if (o === m || !o.veh) continue;
        const ahead = ((alongX ? o.x : o.y) - p) * d;
        if (ahead <= 0) continue;
        const gap = ahead - o.veh.half - veh.half - 0.18;
        if (gap < 6) limit = Math.min(limit, Math.sqrt(2 * BRAKE * Math.max(0, gap)));
      }
      let pullTo = 0;
      if (veh.stops) {
        if (veh.dwell > 0) {
          veh.dwell -= dt;
          limit = 0;
          pullTo = 1;
        } else
          for (const s of veh.stops) {
            if (s === veh.served) continue;
            const ahead = (s - p) * d;
            if (ahead < -0.05 || ahead > 6) continue;
            limit = Math.min(limit, Math.sqrt(2 * BRAKE * 0.6 * Math.max(0, ahead)));
            if (ahead < 1.6) pullTo = 1;
            if (ahead < 0.08 && veh.v < 0.2) {
              veh.dwell = 3.5;
              veh.served = s;
            }
          }
        veh.pull += Math.max(-dt * 0.8, Math.min(dt * 0.8, pullTo - veh.pull));
      }
      veh.v = veh.v < limit ? Math.min(limit, veh.v + ACCEL * dt) : limit;
      p += d * veh.v * dt;
      if (p < m.bounds[0] || p >= m.bounds[1]) {
        p = p < m.bounds[0] ? m.bounds[1] - 0.01 : m.bounds[0];
        veh.served = NaN;
      }
      const lat = veh.lat + veh.curb * veh.pull * 0.24;
      if (alongX) {
        m.x = p;
        m.y = lat;
      } else {
        m.y = p;
        m.x = lat;
      }
      m.obj.position.set(m.x, 0, m.y);
      m.obj.rotation.y = alongX ? (m.dx > 0 ? 0 : Math.PI) : m.dy > 0 ? -Math.PI / 2 : Math.PI / 2;
      if (veh.lights && veh.lights.visible !== lightsOn) veh.lights.visible = lightsOn;
    }
  }

  // ---------------------------------------------------------------- park life & rides (purely visual)
  /** Instanced crowd: sidewalk walkers and park visitors (a fixed handful of draw calls for everyone). */
  private crowd: Crowd | null = null;
  private folk: Folk[] = [];
  private parkZones: ParkZone[] = [];
  private parkBusy = 1;
  private parkBusyAt = -1e9;
  private readonly crowdPose: CrowdPose = { x: 0, y: 0, z: 0, heading: 0, scale: 1, phase: 0, walk: 0, sit: 0, balloon: -1, t: 0 };
  private readonly crowdNdc = new THREE.Vector3();
  private crowdLooks: CrowdLook[] | null = null;

  private ensureCrowd(): Crowd {
    if (!this.crowd) {
      this.crowd = new Crowd(this.charMat, 240, 64, this.shadows && this.quality.crowdShadows);
      this.scene.add(this.crowd.group);
      this.offs.push(() => this.crowd?.dispose());
    }
    return this.crowd;
  }

  private addFolk(chunk: string, look: Appearance, scale: number, mover?: Mover, v?: Visitor) {
    this.ensureCrowd();
    this.crowdLooks ??= NPC_LOOKS.map(crowdLook);
    const i = NPC_LOOKS.indexOf(look);
    this.folk.push({ chunk, look: i >= 0 ? this.crowdLooks[i]! : crowdLook(look), scale, mover, lastPhase: mover?.phase ?? 0, walk: 0, v });
  }

  private dropParkLife(key: string) {
    this.folk = this.folk.filter((f) => f.chunk !== key);
    this.parkZones = this.parkZones.filter((z) => z.chunk !== key);
  }

  /** Spinners turn, carousel horses bob, coaster trains run: all from the frame time, allocation-free. */
  private animateSpinner(sp: THREE.Object3D, ts: number) {
    const u = sp.userData.spin as { axis: 'x' | 'y' | 'z'; speed: number; phase: number } | undefined;
    if (u) {
      sp.rotation[u.axis] = ts * u.speed + u.phase;
      const h = sp.userData.horses as THREE.InstancedMesh | undefined;
      if (h) {
        placeHorses(h.userData.horses as Horses, ts + u.phase, h.instanceMatrix.array as Float32Array);
        h.instanceMatrix.needsUpdate = true;
      }
      return;
    }
    const ride = sp.userData.ride as Ride | undefined;
    if (ride && sp instanceof THREE.InstancedMesh) {
      placeRide(ride, ts, sp.instanceMatrix.array as Float32Array);
      sp.instanceMatrix.needsUpdate = true;
    }
  }

  /** Visitors for the park blocks (kind 'park', the amusement park included) of a freshly built chunk. */
  private spawnVisitors(c: ChunkMeta) {
    let seed = ((c.cx * 2654435761) ^ (c.cy * 40503) ^ 0x5eed) >>> 0;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const q = this.quality;
    const per = CHUNK_SIZE / GRID_PERIOD;
    let objects: WorldObject[] | null = null;
    let decor: DecorItem[] | null = null;
    for (let j = 0; j < per; j++)
      for (let i = 0; i < per; i++) {
        const X0 = (c.cx * per + i) * GRID_PERIOD + BLOCK_START;
        const Z0 = (c.cy * per + j) * GRID_PERIOD + BLOCK_START;
        if (novaBlockAt(X0, Z0)?.kind !== 'park') continue;
        objects ??= generateChunk(WORLD_SEED, c.cx, c.cy, this.statusOf).objects;
        const zone: ParkZone = { chunk: c.key, x0: X0, z0: Z0, free: new Uint8Array(BLOCK_SIZE * BLOCK_SIZE), path: new Uint8Array(BLOCK_SIZE * BLOCK_SIZE), cells: [], pathCells: [], sights: [], queue: null };
        const inZone = (x: number, z: number) => x >= X0 && z >= Z0 && x < X0 + BLOCK_SIZE && z < Z0 + BLOCK_SIZE;
        for (let z = 0; z < BLOCK_SIZE; z++) for (let x = 0; x < BLOCK_SIZE; x++) zone.free[z * BLOCK_SIZE + x] = resolveTile(WORLD_SEED, X0 + x, Z0 + z, this.statusOf).tile === Tile.PARK ? 1 : 0;
        const seats: [number, number, number, number][] = [];
        for (const o of objects) {
          if (!inZone(o.x, o.y)) continue;
          zone.free[(o.y - Z0) * BLOCK_SIZE + (o.x - X0)] = 0;
          if (o.kind === 'bench') seats.push([o.x + 0.5, o.y + 0.5, 0.035, o.v === 0 ? Math.PI : -Math.PI / 2]);
        }
        // block decoration: paths to stroll along, benches to sit on; beds, props and the pond are in the way
        decor ??= chunkDecor(WORLD_SEED, c.cx, c.cy, this.statusOf, objects);
        for (const it of decor) {
          if (!inZone(Math.floor(it.x), Math.floor(it.y))) continue;
          if (it.kind === 'parkpath') {
            zone.path[(Math.floor(it.y) - Z0) * BLOCK_SIZE + (Math.floor(it.x) - X0)] = 1;
            continue;
          }
          if (FLAT_DECOR.has(it.kind) && it.kind !== 'pond') continue;
          for (let z = Math.floor(it.y); z < Math.ceil(it.y + it.d - 1e-3); z++) for (let x = Math.floor(it.x); x < Math.ceil(it.x + it.w - 1e-3); x++) if (inZone(x, z)) zone.free[(z - Z0) * BLOCK_SIZE + (x - X0)] = 0;
          if (it.kind === 'bench' && it.tier <= q.decor) seats.push([it.x + it.w / 2, it.y + it.d / 2, 0.035, it.w > it.d ? Math.PI : -Math.PI / 2]);
        }
        let water = 0;
        for (let k = 0; k < zone.free.length; k++) if (!zone.free[k] && resolveTile(WORLD_SEED, X0 + (k % BLOCK_SIZE), Z0 + Math.floor(k / BLOCK_SIZE), this.statusOf).tile !== Tile.PARK) water++;
        if (water) zone.sights.push([X0 + 6, Z0 + 6]);
        let seller: [number, number] | null = null;
        for (const { dto: b } of c.buildings) {
          if (!inZone(b.x, b.y)) continue;
          for (let z = b.y; z < b.y + b.d; z++) for (let x = b.x; x < b.x + b.w; x++) if (inZone(x, z)) zone.free[(z - Z0) * BLOCK_SIZE + (x - X0)] = 0;
          zone.sights.push([b.x + b.w / 2, b.y + b.d / 2]);
          const x1 = b.x + b.w;
          const z1 = b.y + b.d;
          if (b.type === 'ferris_wheel') {
            // the ticket booth queue runs along the rail inside the wheel's plaza (models.ts ferrisWheel)
            zone.queue = { x: x1 - 0.95, z: z1 - 0.78, y: 0.065, exitZ: z1 + 0.4, max: q.walkers > 2 ? q.walkers - 2 : 2, members: [], timer: 6 };
            if (q.facadeDetail > 0) seats.push([b.x + 0.95, z1 - 0.21, 0.065, Math.PI], [x1 - 0.21, b.y + 1.0, 0.065, -Math.PI / 2]);
            seller = [x1 + 0.5, z1 + 0.6];
          }
        }
        for (let k = 0; k < zone.free.length; k++) if (zone.free[k]) (zone.path[k] ? zone.pathCells : zone.cells).push(k);
        zone.cells.push(...zone.pathCells);
        if (!zone.cells.length) continue;
        this.parkZones.push(zone);
        const amusement = !!zone.queue;
        const visitor = (mode: Visitor['mode'], x: number, z: number, y: number, heading: number, rank: number): Visitor => ({ zone, mode, x, z, y, heading, phase: rnd() * 6, speed: 0.32 + rnd() * 0.22, timer: rnd() * 4, tx: x, tz: z, next: null, toQueue: false, balloon: -1, rank });
        const look = () => NPC_LOOKS[Math.floor(rnd() * NPC_LOOKS.length)]!;
        // strollers
        const roam = amusement ? q.walkers * 2 + 2 : q.walkers;
        for (let k = 0; k < roam; k++) {
          const cell = zone.cells[Math.floor(rnd() * zone.cells.length)]!;
          const v = visitor('pause', X0 + (cell % BLOCK_SIZE) + 0.2 + rnd() * 0.6, Z0 + Math.floor(cell / BLOCK_SIZE) + 0.2 + rnd() * 0.6, 0.035, rnd() * 6.28, rnd());
          if (amusement && rnd() < 0.35) v.balloon = Math.floor(rnd() * 6);
          this.addFolk(c.key, look(), 0.88 + rnd() * 0.08, undefined, v);
        }
        // a queue at the ticket booth
        const qu = zone.queue;
        if (qu)
          for (let k = 0; k < qu.max; k++) {
            const v = visitor('queue', qu.x - k * 0.28, qu.z, qu.y, Math.PI / 2, rnd() * 0.8);
            qu.members.push(v);
            this.addFolk(c.key, look(), 0.9, undefined, v);
          }
        // people on the benches
        for (const [k, st] of seats.entries()) {
          if (!amusement && k > 1) break;
          if (rnd() < 0.25) continue;
          this.addFolk(c.key, look(), 0.9, undefined, visitor('sit', st[0], st[1], st[2], st[3], rnd() * 0.7));
        }
        // the balloon seller by the wheel
        if (seller) {
          // on the free tile nearest to the wheel's corner
          let best = 1e9;
          let at = seller;
          for (const cell of zone.cells) {
            const x = X0 + (cell % BLOCK_SIZE) + 0.5;
            const z = Z0 + Math.floor(cell / BLOCK_SIZE) + 0.5;
            const dd = Math.hypot(x - seller[0], z - seller[1]);
            if (dd < best) {
              best = dd;
              at = [x, z];
            }
          }
          zone.free[(Math.floor(at[1]) - Z0) * BLOCK_SIZE + (Math.floor(at[0]) - X0)] = 0;
          zone.cells = zone.cells.filter((k) => zone.free[k]);
          zone.pathCells = zone.pathCells.filter((k) => zone.free[k]);
          const sv = visitor('sell', at[0], at[1], 0.035, Math.PI * 0.25, 0);
          this.addFolk(c.key, look(), 0.95, undefined, sv);
        }
      }
  }

  /** Is the straight walk from (ax, az) to (bx, bz) clear of trees, benches, water and buildings? */
  private parkClear(zn: ParkZone, ax: number, az: number, bx: number, bz: number) {
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.25);
    for (let k = 1; k <= n; k++) {
      const x = Math.floor(ax + ((bx - ax) * k) / n) - zn.x0;
      const z = Math.floor(az + ((bz - az) * k) / n) - zn.z0;
      if (x < 0 || z < 0 || x >= BLOCK_SIZE || z >= BLOCK_SIZE || !zn.free[z * BLOCK_SIZE + x]) return false;
    }
    return true;
  }

  /** Pick the next free spot in sight (a few tries, then a neighbouring tile). */
  private parkWander(v: Visitor) {
    const zn = v.zone;
    // on a path: mostly keep to it, walking a few tiles along it in some direction
    const px = Math.floor(v.x) - zn.x0;
    const pz = Math.floor(v.z) - zn.z0;
    if (px >= 0 && pz >= 0 && px < BLOCK_SIZE && pz < BLOCK_SIZE && zn.path[pz * BLOCK_SIZE + px] && Math.random() < 0.8) {
      const d0 = Math.floor(Math.random() * 4);
      for (let k = 0; k < 4; k++) {
        const d = (d0 + k) % 4;
        const sx = d === 0 ? 1 : d === 1 ? -1 : 0;
        const sz = d === 2 ? 1 : d === 3 ? -1 : 0;
        let n = 0;
        while (n < 6) {
          const nx = px + sx * (n + 1);
          const nz = pz + sz * (n + 1);
          if (nx < 0 || nz < 0 || nx >= BLOCK_SIZE || nz >= BLOCK_SIZE || !zn.path[nz * BLOCK_SIZE + nx] || !zn.free[nz * BLOCK_SIZE + nx]) break;
          n++;
        }
        if (!n) continue;
        const len = 1 + Math.floor(Math.random() * n);
        // keep to one side of the path, like people do
        v.tx = zn.x0 + px + sx * len + 0.5 + (sz ? 0.18 * sz : 0) + (Math.random() - 0.5) * 0.12;
        v.tz = zn.z0 + pz + sz * len + 0.5 - (sx ? 0.18 * sx : 0) + (Math.random() - 0.5) * 0.12;
        v.mode = 'walk';
        return;
      }
    }
    for (let k = 0; k < 10; k++) {
      const list = k < 6 && zn.pathCells.length ? zn.pathCells : zn.cells;
      const cell = list[Math.floor(Math.random() * list.length)]!;
      const x = zn.x0 + (cell % BLOCK_SIZE) + 0.2 + Math.random() * 0.6;
      const z = zn.z0 + Math.floor(cell / BLOCK_SIZE) + 0.2 + Math.random() * 0.6;
      if (Math.hypot(x - v.x, z - v.z) > 0.8 && this.parkClear(zn, v.x, v.z, x, z)) {
        v.tx = x;
        v.tz = z;
        v.mode = 'walk';
        return;
      }
    }
    const cx = Math.floor(v.x) - zn.x0;
    const cz = Math.floor(v.z) - zn.z0;
    const k0 = Math.floor(Math.random() * 4);
    for (let k = 0; k < 4; k++) {
      const d = (k + k0) % 4;
      const nx = cx + (d === 0 ? 1 : d === 1 ? -1 : 0);
      const nz = cz + (d === 2 ? 1 : d === 3 ? -1 : 0);
      if (nx < 0 || nz < 0 || nx >= BLOCK_SIZE || nz >= BLOCK_SIZE || !zn.free[nz * BLOCK_SIZE + nx]) continue;
      v.tx = zn.x0 + nx + 0.5;
      v.tz = zn.z0 + nz + 0.5;
      v.mode = 'walk';
      return;
    }
    v.timer = 2;
  }

  private stepVisitor(v: Visitor, dt: number) {
    const zn = v.zone;
    if (v.mode === 'sit' || v.mode === 'sell') return;
    let tx = v.tx;
    let tz = v.tz;
    if (v.mode === 'queue' && zn.queue) {
      const i = zn.queue.members.indexOf(v);
      tx = zn.queue.x - i * 0.28;
      tz = zn.queue.z;
    }
    if (v.mode === 'pause') {
      v.timer -= dt;
      if (v.timer > 0) return;
      const qu = zn.queue;
      if (qu && qu.members.length < qu.max && Math.random() < 0.3) {
        // join the back of the queue: walk to the plaza edge below the slot, then step in
        const sx = qu.x - qu.members.length * 0.28;
        if (this.parkClear(zn, v.x, v.z, sx, qu.exitZ)) {
          v.tx = sx;
          v.tz = qu.exitZ;
          v.next = null;
          v.toQueue = true;
          v.mode = 'walk';
          qu.members.push(v);
          return;
        }
      }
      this.parkWander(v);
      return;
    }
    const dx = tx - v.x;
    const dz = tz - v.z;
    const d = Math.hypot(dx, dz);
    const step = v.speed * dt;
    if (d > 0.03) {
      v.x += (dx / d) * Math.min(step, d);
      v.z += (dz / d) * Math.min(step, d);
      v.heading = Math.atan2(dx, dz);
      v.phase += dt * 8 * v.speed * 1.4;
      // in the queue they shuffle forward; a joiner steps onto the plaza on the last leg
      if (v.mode === 'queue') v.y = zn.queue?.y ?? v.y;
      return;
    }
    if (v.mode === 'queue') {
      v.heading = Math.PI / 2;
      return;
    }
    // arrived
    if (v.next) {
      v.tx = v.next[0];
      v.tz = v.next[1];
      v.next = null;
      v.y = 0.035;
      return;
    }
    if (v.toQueue) {
      v.toQueue = false;
      v.mode = 'queue';
      return;
    }
    v.mode = 'pause';
    v.timer = 1.5 + Math.random() * 4;
    // face the nearest ride (or the pond) while pausing
    let best = 1e9;
    for (const [sx, sz] of zn.sights) {
      const dd = Math.hypot(sx - v.x, sz - v.z);
      if (dd < best && dd < 5) {
        best = dd;
        v.heading = Math.atan2(sx - v.x, sz - v.z);
      }
    }
  }

  /** Steps the visitors, then writes everyone on screen (walkers + visitors) into the instanced crowd. */
  private updateParkLife(dt: number, ts: number, now: number) {
    const crowd = this.crowd;
    if (!crowd) return;
    // the park is busy by day and quiet late at night (re-read every few seconds)
    if (now - this.parkBusyAt > 3000 || now < this.parkBusyAt) {
      this.parkBusyAt = now;
      const dayMs = this.meta?.dayLengthMs ?? 2 * 3600_000;
      let h = gameClock(now, dayMs, this.meta?.epoch).hour;
      if (Number.isFinite(DEV_HOUR)) h = DEV_HOUR;
      this.parkBusy = h >= 8 && h < 22 ? 1 : h >= 6 && h < 23 ? 0.6 : 0.25;
    }
    for (const zn of this.parkZones) {
      const qu = zn.queue;
      if (!qu || !qu.members.length) continue;
      qu.timer -= dt;
      const front = qu.members[0]!;
      if (qu.timer <= 0 && front.mode === 'queue') {
        // the first in line has a ticket: off they go (back out of the plaza, then into the park)
        qu.members.shift();
        front.mode = 'walk';
        front.tx = front.x;
        front.tz = qu.exitZ;
        front.next = [front.x - 0.6 - Math.random() * 1.5, qu.exitZ + 0.3 + Math.random() * 0.8];
        qu.timer = 5 + Math.random() * 6;
      }
    }
    const P = this.crowdPose;
    const ndc = this.crowdNdc;
    P.t = ts;
    crowd.begin();
    for (const f of this.folk) {
      if (f.mover) {
        const m = f.mover;
        const moving = m.phase !== f.lastPhase;
        f.lastPhase = m.phase;
        f.walk += Math.max(-dt * 6, Math.min(dt * 6, (moving ? 1 : 0) - f.walk));
        P.x = m.obj.position.x;
        P.y = m.obj.position.y;
        P.z = m.obj.position.z;
        P.heading = m.obj.rotation.y;
        P.phase = m.phase;
        P.walk = f.walk;
        P.sit = 0;
        P.balloon = -1;
      } else if (f.v) {
        const v = f.v;
        this.stepVisitor(v, dt);
        if (v.rank > this.parkBusy && v.mode !== 'queue') continue;
        const moving = v.phase !== f.lastPhase;
        f.lastPhase = v.phase;
        f.walk += Math.max(-dt * 6, Math.min(dt * 6, (moving ? 1 : 0) - f.walk));
        P.x = v.x;
        P.y = v.y;
        P.z = v.z;
        P.heading = v.heading;
        P.phase = v.phase;
        P.walk = f.walk;
        P.sit = v.mode === 'sit' ? 1 : 0;
        P.balloon = v.balloon;
      } else continue;
      // only people on screen go into the instance buffers
      ndc.set(P.x, P.y + 0.3, P.z).project(this.camera);
      if (ndc.x < -1.1 || ndc.x > 1.1 || ndc.y < -1.1 || ndc.y > 1.1) continue;
      P.scale = f.scale;
      crowd.person(P, f.look);
      if (f.v?.mode === 'sell') {
        // the seller's bunch: balloons on strings fanning out above the hand
        const hx = P.x + Math.cos(P.heading) * 0.12;
        const hz = P.z - Math.sin(P.heading) * 0.12;
        for (let k = 0; k < 7; k++) {
          const a = k * 2.4 + Math.sin(ts * 0.9 + k) * 0.08;
          const lean = 0.12 + (k % 3) * 0.07;
          crowd.balloon(hx, P.y + 0.3, hz, Math.cos(a) * lean, Math.sin(a) * lean, 0.8 + (k % 2) * 0.16, k);
        }
      }
    }
    crowd.end();
  }

  // ---------------------------------------------------------------- players
  private ensurePlayer(id: string, name: string, look: Appearance, isMe: boolean): PlayerView {
    let pv = isMe ? this.me : this.players.get(id);
    if (pv) {
      restyle(pv.ch, look);
      syncGhost(pv.ch);
    }
    if (!pv) {
      const ch = makeCharacter(look, this.charMat, this.shadows);
      addGhost(ch, isMe ? GHOST_ME : GHOST_OTHER);
      ch.root.scale.setScalar(1.12);
      this.scene.add(ch.root);
      const label = document.createElement('div');
      label.className = `world-label${isMe ? ' me' : ''}`;
      this.labels.appendChild(label);
      pv = { ch, label, trip: null, x: 0, y: 0, heading: 0, phase: 0 };
      if (isMe) this.me = pv;
      else this.players.set(id, pv);
    }
    if (pv.label.textContent !== name) pv.label.textContent = name;
    return pv;
  }

  /** Spawns the teleport flash at a tile position. */
  private teleportFx(x: number, y: number) {
    if (!this.tpMats) {
      const beam = new THREE.MeshBasicMaterial({ color: '#7dd3fc', transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const ring = new THREE.MeshBasicMaterial({ color: '#22d3ee', transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      this.tpMats = { beam, ring, beamGeo: new THREE.CylinderGeometry(0.32, 0.42, 2.6, 16, 1, true), ringGeo: new THREE.RingGeometry(0.3, 0.42, 32) };
    }
    const g = new THREE.Group();
    const col = new THREE.Mesh(this.tpMats.beamGeo, this.tpMats.beam.clone());
    col.position.y = 1.3;
    const ring = new THREE.Mesh(this.tpMats.ringGeo, this.tpMats.ring.clone());
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.09;
    g.add(col, ring);
    g.position.set(x, 0, y);
    this.scene.add(g);
    this.tpFx.push({ group: g, t0: performance.now() });
  }

  private updateTeleportFx(t: number) {
    this.tpFx = this.tpFx.filter((f) => {
      const k = (t - f.t0) / TP_MS;
      const [col, ring] = f.group.children as THREE.Mesh[];
      if (k >= 1) {
        this.scene.remove(f.group);
        (col!.material as THREE.Material).dispose();
        (ring!.material as THREE.Material).dispose();
        return false;
      }
      (col!.material as THREE.MeshBasicMaterial).opacity = 0.85 * (1 - k) * Math.min(1, k * 6);
      col!.scale.set(1 - k * 0.6, 0.4 + k * 0.9, 1 - k * 0.6);
      ring!.scale.setScalar(1 + k * 3.2);
      (ring!.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - k);
      return true;
    });
  }

  /** Moves a player view to a new spot; a jump plays the teleport effect at both ends. */
  private jumpTo(pv: PlayerView, x: number, y: number, fx: boolean) {
    if (fx && Math.hypot(pv.x - x, pv.y - y) > TP_JUMP && (pv.x !== 0 || pv.y !== 0)) {
      this.teleportFx(pv.x, pv.y);
      this.teleportFx(x, y);
      pv.appearAt = performance.now();
    }
    pv.x = x;
    pv.y = y;
  }

  private placePlayer(pv: PlayerView, now: number, dt: number) {
    let x = pv.x;
    let y = pv.y;
    let moving = false;
    if (pv.live && this.street) {
      // street walks: the server's path and start time, at the street walking speed
      const p = pathPos(pv.live.path, pv.live.t0, Date.now() + this.street.off, RT_STREET_SPEED);
      pv.x = x = p.x + 0.5;
      pv.y = y = p.y + 0.5;
      moving = !p.done;
      if (moving && (p.dx || p.dy)) pv.heading = Math.atan2(p.dx, p.dy);
    } else if (pv.trip && now < pv.trip.arriveAt) {
      const t = Math.max(0, Math.min(1, (now - pv.trip.departAt) / (pv.trip.arriveAt - pv.trip.departAt)));
      const p = pointAlong(pv.trip.path, t);
      x = p.x + 0.5;
      y = p.y + 0.5;
      moving = true;
      if (p.dx || p.dy) pv.heading = Math.atan2(p.dx, p.dy);
    } else if (pv.trip) {
      const last = pv.trip.path[pv.trip.path.length - 1];
      if (last) {
        pv.x = last[0] + 0.5;
        pv.y = last[1] + 0.5;
        x = pv.x;
        y = pv.y;
      }
      pv.trip = null;
    }
    pv.phase += dt * (moving ? 9 : 0);
    const r = pv.ch.root;
    r.position.set(x, 0.07, y);
    if (pv.appearAt !== undefined) {
      // materialize: grow from a thin sliver after a teleport
      const k = Math.min(1, (performance.now() - pv.appearAt) / 420);
      const e = 1 - (1 - k) * (1 - k);
      r.scale.set(1.12 * e, 1.12 * (0.2 + 0.8 * e), 1.12 * e);
      if (k >= 1) pv.appearAt = undefined;
    }
    r.rotation.y += (((pv.heading - r.rotation.y + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * Math.min(1, dt * 10);
    pose(pv.ch, pv.phase, moving ? 1 : 0);
    return { x, y };
  }

  private placeLabel(pv: PlayerView, w: number, h: number) {
    if (pv.bubble && pv.bubble.until && performance.now() > pv.bubble.until) {
      pv.bubble.el.style.display = 'none';
      pv.bubble.until = 0;
    }
    const v = new THREE.Vector3(pv.ch.root.position.x, 0.95, pv.ch.root.position.z).project(this.camera);
    const vis = v.z < 1 && v.x > -1.2 && v.x < 1.2 && v.y > -1.2 && v.y < 1.2;
    pv.label.style.display = vis ? '' : 'none';
    if (vis) pv.label.style.transform = `translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px) translate(-50%, -100%)`;
  }

  private async pollPresence() {
    const a = this.target;
    try {
      const r = await get<{ players: PresenceDTO[] }>(`/world/presence?x0=${Math.floor(a.x - 48)}&y0=${Math.floor(a.z - 48)}&x1=${Math.floor(a.x + 48)}&y1=${Math.floor(a.z + 48)}`);
      if (this.disposed) return;
      const seen = new Set<string>();
      // Players standing on the same cell (a popular entrance) are spread around it so every character and its
      // name plate stays visible. Stable order (by id) keeps each player in the same spot between polls.
      const taken = new Map<string, number>();
      const meCell = this.me ? `${Math.floor(this.me.x)},${Math.floor(this.me.y)}` : '';
      if (meCell) taken.set(meCell, 1);
      for (const p of [...r.players].sort((a, b) => (a.publicId < b.publicId ? -1 : 1))) {
        seen.add(p.publicId);
        if (this.players.get(p.publicId)?.live) continue; // the street server already moves them
        const known = this.players.has(p.publicId);
        const pv = this.ensurePlayer(p.publicId, p.name, p.appearance ?? DEFAULT_APPEARANCE, false);
        const cell = `${p.x},${p.y}`;
        const slot = taken.get(cell) ?? 0;
        taken.set(cell, slot + 1);
        const ang = slot * 2.39996; // golden angle
        const rad = slot === 0 ? 0 : 0.55 + 0.25 * Math.floor((slot - 1) / 6);
        this.jumpTo(pv, p.x + 0.5 + Math.sin(ang) * rad, p.y + 0.5 + Math.cos(ang) * rad, known && !p.trip);
        pv.trip = p.trip;
      }
      for (const [id, pv] of this.players) if (!seen.has(id) && !pv.live) this.dropPlayer(id, pv);
    } catch {
      /* ignore */
    }
  }

  private async pollUpdates() {
    try {
      const r = await get<{ version: number; resync: boolean; changed: string[] }>(`/world/updates?since=${this.version}`);
      if (r.version === this.version) return;
      this.version = r.version;
      if (r.resync) return void this.loadMeta();
      const meta = await get<WorldMetaDTO>('/world/meta');
      const moved = meta.chunks.filter((c) => this.statusOf(c.cx, c.cy) !== c.status).map((c) => chunkKey(c.cx, c.cy));
      for (const c of meta.chunks) this.statuses.set(chunkKey(c.cx, c.cy), c.status);
      this.meta = meta;
      await this.reloadChunks([...new Set([...r.changed, ...moved, ...this.neighbours(moved)])]);
    } catch {
      /* ignore */
    }
  }

  // ---------------------------------------------------------------- atmosphere
  private updateAtmosphere(now: number, dt: number) {
    const dayMs = this.meta?.dayLengthMs ?? 2 * 3600_000;
    let clk = gameClock(now, dayMs, this.meta?.epoch);
    // Dev-only visual QA: ?hour=12 pins the displayed time of day. Never affects game logic (server-side).
    if (Number.isFinite(DEV_HOUR)) clk = gameClock(now + (((DEV_HOUR - clk.hour + 24) % 24) * dayMs) / 24, dayMs, this.meta?.epoch);
    const hour = clk.hour;
    const cx = Math.floor(this.target.x / CHUNK_SIZE);
    const cy = Math.floor(this.target.z / CHUNK_SIZE);
    this.weather = weatherAt(WORLD_SEED, cx, cy, chunkBiome(WORLD_SEED, cx, cy), now);
    if (DEV_WEATHER) this.weather = { ...this.weather, kind: DEV_WEATHER as Weather['kind'], intensity: 0.7 };
    const k = this.weather.kind;
    const wi = this.weather.intensity;
    const overcast = k === 'rain' || k === 'storm' ? 0.55 + 0.3 * wi : k === 'fog' ? 0.5 : k === 'cloudy' ? 0.3 : k === 'snow' ? 0.4 : 0;
    const light = clk.light;
    const day = Math.max(0, Math.min(1, (light - 0.15) / 0.85));

    // sun path: rises in the east (left-back), sets in the west; the moon takes over at night
    const dayT = Math.max(0, Math.min(1, (hour - 6) / 13));
    const isDay = hour > 5.5 && hour < 19.8;
    // elevation 14°…52°, azimuth sweeps from front-left (morning) through back-left (noon) to back-right
    const elev = isDay ? THREE.MathUtils.degToRad(14 + 38 * Math.sin(dayT * Math.PI)) : THREE.MathUtils.degToRad(48);
    const az = isDay ? lerp(Math.PI * 0.55, Math.PI * 1.45, dayT) : Math.PI * 1.1;
    const dir = new THREE.Vector3(Math.cos(az) * Math.cos(elev), Math.sin(elev), Math.sin(az) * Math.cos(elev));
    this.sun.position.copy(this.target).addScaledVector(dir, 70);
    this.sun.target.position.copy(this.target);
    this.sun.color.copy(keyColor(hour, SUN));
    // golden hour: a warm, slightly stronger low sun around sunrise and sunset
    const golden = Math.max(0, 1 - Math.abs(hour - 18.6) / 1.4, 1 - Math.abs(hour - 6.6) / 1.1) * (1 - overcast);
    this.sun.intensity = (isDay ? 0.4 + 2.4 * day + golden * 0.7 : 0.45) * (1 - overcast * 0.7);
    const sky = keyColor(hour, SKY);
    const grey = new THREE.Color('#9aa6b4').multiplyScalar(0.35 + 0.65 * day);
    sky.lerp(grey, overcast);
    this.hemi.color.copy(sky).lerp(new THREE.Color('#ffffff'), 0.35);
    this.hemi.groundColor.set('#2a2f4a').lerp(GROUND_DAY, smooth(Math.min(1, day / 0.6))).lerp(GROUND_GOLD, golden * 0.6);
    this.hemi.intensity = 0.55 + 0.85 * day + this.flash * 3;
    this.renderer.setClearColor(sky);
    if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.color.copy(sky);
      if (k === 'fog') this.scene.fog.near = CAM_DIST - this.view * (0.6 + 0.8 * wi);
    }
    if (k === 'storm' && Math.random() < 0.003) this.flash = 1;
    this.flash = Math.max(0, this.flash - dt * 4);

    const lamps = clk.lamps;
    // night glow: uniforms only (no geometry rebuilds); windows re-roll slowly on their own clocks
    this.night.uTime.value = (now / 1000) % 86400;
    this.night.uShare.value = windowShare(hour);
    if (Math.abs(lamps - this.lampsOn) > 0.005) {
      this.lampsOn = lamps;
      this.night.uLamps.value = lamps;
      (this.mats.glow as THREE.MeshBasicMaterial).opacity = lamps * 0.9;
      this.carMats.lit.emissiveIntensity = 0.3 + lamps * 2.2;
    }
    bus.dispatchEvent(new CustomEvent('clock', { detail: { hour: clk.hour, minute: clk.minute, phase: clk.phase, weather: k } }));
  }

  private updateRain(dt: number) {
    const k = this.weather?.kind;
    const falling = k === 'rain' || k === 'storm' || k === 'snow';
    const c = this.rainCanvas;
    const g = c.getContext('2d')!;
    const season = getSeason();
    if (!falling && (season === 'autumn' || season === 'spring') && this.quality.effects) return this.drawDrift(g, dt, season);
    if (!falling) {
      if (this.drops.length) {
        g.clearRect(0, 0, c.width, c.height);
        this.drops.length = 0;
      }
      return;
    }
    g.clearRect(0, 0, c.width, c.height);
    const { width, height } = c;
    const s = width / (this.host.clientWidth || 1);
    const target = Math.floor((k === 'storm' ? 260 : 140) * (this.weather?.intensity ?? 0.5));
    while (this.drops.length < target) this.drops.push({ x: Math.random() * width, y: Math.random() * height, s: 0.6 + Math.random() * 0.8 });
    const snow = k === 'snow';
    g.strokeStyle = 'rgba(210,230,255,0.55)';
    g.fillStyle = 'rgba(255,255,255,0.9)';
    g.lineWidth = s;
    g.beginPath();
    for (const d of this.drops) {
      d.y += (snow ? 40 : 600) * d.s * dt * s;
      d.x += (snow ? Math.sin(d.y / 30) * 20 : -70) * dt * s;
      if (d.y > height) {
        d.y = -10;
        d.x = Math.random() * width;
      }
      if (snow) g.fillRect(d.x, d.y, 2.5 * d.s * s, 2.5 * d.s * s);
      else {
        g.moveTo(d.x, d.y);
        g.lineTo(d.x - 3 * s, d.y + 12 * d.s * s);
      }
    }
    g.stroke();
  }

  /** FPS / CPU frame time / renderer counters, once a second. Also drives the one-step "auto" downgrade. */
  private measure(t: number, workMs: number) {
    const w = this.fpsWin;
    if (!w.t0) w.t0 = t;
    w.frames++;
    w.work += workMs;
    if (this.stats.worldReadyMs === null && this.chunks.size > 0) this.stats.worldReadyMs = Math.round(performance.now() - this.startedAt);
    if (t - w.t0 < 1000) return;
    const info = this.renderer.info;
    const mem = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
    Object.assign(this.stats, {
      fps: Math.round((w.frames * 1000) / (t - w.t0)),
      frameMs: +(w.work / w.frames).toFixed(1),
      drawCalls: info.render.calls,
      triangles: info.render.triangles,
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      heapMB: mem ? Math.round(mem.usedJSHeapSize / 1048576) : null,
      chunks: this.chunks.size,
    });
    w.frames = 0;
    w.work = 0;
    w.t0 = t;
    if (this.perfEl) {
      const st = this.stats;
      this.perfEl.textContent = `${st.fps} fps · ${st.frameMs} ms cpu\n${st.drawCalls} calls · ${(st.triangles / 1000).toFixed(0)}k tris\ngeo ${st.geometries} · tex ${st.textures} · chunks ${st.chunks}\nheap ${st.heapMB ?? '—'} MB · ready ${st.worldReadyMs ?? '…'} ms\n${st.quality} @${st.pixelRatio}x`;
    }
    // auto quality: after warm-up, 5 slow seconds in a row → step down once (remembered for next launch)
    if (getPref() === 'auto' && t - this.startedAt > 8000 && document.visibilityState === 'visible') {
      this.slowWindows = this.stats.fps < 28 ? this.slowWindows + 1 : 0;
      const lower = lowerLevel(this.quality.level);
      if (this.slowWindows >= 5 && lower && this.opts.onDowngrade) {
        this.slowWindows = -1e9;
        rememberAuto(lower);
        this.opts.onDowngrade(lower);
      }
    }
  }

  /** Seasonal ambience: a few drifting leaves (autumn) or petals (spring). Cheap 2D overlay. */
  private drawDrift(g: CanvasRenderingContext2D, dt: number, season: Season) {
    const c = this.rainCanvas;
    g.clearRect(0, 0, c.width, c.height);
    const s = c.width / (this.host.clientWidth || 1);
    while (this.drops.length < 22) this.drops.push({ x: Math.random() * c.width, y: Math.random() * c.height, s: 0.6 + Math.random() * 0.8 });
    const cols = season === 'autumn' ? ['#f59e0b', '#ea580c', '#facc15', '#b45309'] : ['#fbcfe8', '#f9a8d4', '#ffffff'];
    const t = performance.now() / 1000;
    this.drops.forEach((d, i) => {
      d.y += 28 * d.s * dt * s;
      d.x += (Math.sin(t * 0.8 + i) * 18 - 10) * dt * s;
      if (d.y > c.height + 10) {
        d.y = -10;
        d.x = Math.random() * c.width * 1.2;
      }
      g.save();
      g.translate(d.x, d.y);
      g.rotate(t * 1.5 * d.s + i);
      g.globalAlpha = 0.75;
      g.fillStyle = cols[i % cols.length]!;
      g.beginPath();
      g.ellipse(0, 0, 4.5 * d.s * s, 2.2 * d.s * s, 0, 0, Math.PI * 2);
      g.fill();
      g.restore();
    });
  }

  // ---------------------------------------------------------------- loop
  private frame = (t: number) => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.frame);
    const work0 = performance.now();
    const dt = Math.min(0.1, (t - this.last) / 1000);
    this.last = t;
    const now = serverNow();

    if (this.tween) {
      const k = Math.min(1, (t - this.tween.t0) / this.tween.dur);
      this.target.lerpVectors(this.tween.from, this.tween.to, smooth(k));
      if (k >= 1) this.tween = null;
      this.updateCamera();
    }
    if (t - this.camSent > 120 && (Math.abs(this.target.x - this.camLast.x) > 0.25 || Math.abs(this.target.z - this.camLast.z) > 0.25)) {
      // the minimap follows the camera
      this.camSent = t;
      this.camLast.copy(this.target);
      bus.dispatchEvent(new CustomEvent('camera', { detail: { x: this.target.x, y: this.target.z } }));
    }
    this.updateVisible();
    this.drainQueue();
    this.updateAtmosphere(now, dt);
    this.updateRain(dt);

    this.updateMovers(dt, now);
    this.updateParkLife(dt, t / 1000, now);

    // plot markers bob and spin; wheels and carousels turn, horses bob, coaster trains run (all from time, no allocations)
    const ts = t / 1000;
    for (const c of this.chunks.values()) {
      for (const sp of c.spinners) this.animateSpinner(sp, ts);
      for (const p of c.plots) {
        p.marker.rotation.y = t / 900;
        p.marker.position.y = (p.marker.userData.baseY as number) + Math.sin(t / 400 + p.id) * 0.08;
      }
    }
    if (this.selection.visible) (this.selection.material as THREE.MeshBasicMaterial).opacity = 0.55 + 0.4 * Math.abs(Math.sin((t - this.selT) / 300));

    const me = useStore.getState().me;
    if (me?.profile) {
      const pv = this.ensurePlayer('me', me.profile.name, me.profile.appearance, true);
      if (this.street && this.myWalk) pv.live = this.myWalk;
      if (pv.live && this.street) {
        // walking on the live street: the street server's path is where I am
      } else if (me.trip?.id !== pv.trip?.id || !pv.trip) {
        pv.trip = me.trip && me.trip.arriveAt > now ? me.trip : null;
        if (!pv.trip) {
          const nx = me.profile.location.x + 0.5;
          const ny = me.profile.location.y + 0.5;
          if (Math.hypot(pv.x - nx, pv.y - ny) > TP_JUMP && (pv.x !== 0 || pv.y !== 0)) {
            this.jumpTo(pv, nx, ny, true);
            if (this.followMe) this.centerOn(nx - 0.5, ny - 0.5, true);
          } else {
            pv.x = nx;
            pv.y = ny;
          }
        }
      }
      const wasAt = this.walkFrom;
      const pos = this.placePlayer(pv, now, dt);
      this.walkFrom = pos;
      const walking = !!pv.live && !!wasAt && (Math.abs(wasAt.x - pos.x) > 1e-4 || Math.abs(wasAt.y - pos.y) > 1e-4);
      if (this.followMe && (pv.trip || walking) && !this.tween) {
        this.target.x = lerp(this.target.x, pos.x, 0.08);
        this.target.z = lerp(this.target.z, pos.y, 0.08);
        this.updateCamera();
      }
    }
    for (const pv of this.players.values()) this.placePlayer(pv, now, dt);
    if (this.tpFx.length) this.updateTeleportFx(t);
    if (this.walkRing) {
      const k = (performance.now() - this.walkRing.t0) / 700;
      const mat = this.walkRing.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = k < 1 ? 0.9 * (1 - k) : 0;
      this.walkRing.mesh.scale.setScalar(1 + Math.min(1, k) * 0.8);
    }
    this.updateMarkers(t);

    this.renderer.render(this.scene, this.camera);
    const w = this.host.clientWidth;
    const h = this.host.clientHeight;
    if (this.me) this.placeLabel(this.me, w, h);
    for (const pv of this.players.values()) this.placeLabel(pv, w, h);

    this.measure(t, performance.now() - work0);

    if (t - this.lastPresence > 15_000) {
      this.lastPresence = t;
      void this.pollPresence();
    }
    if (t - this.lastUpdates > 20_000) {
      this.lastUpdates = t;
      if (this.meta) void this.pollUpdates();
    }
  };
}
