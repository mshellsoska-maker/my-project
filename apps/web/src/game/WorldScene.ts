import Phaser from 'phaser';
import { ambientTint, depthOf, gameClock, pointAlong, screenToWorld, weatherAt, worldToScreen, type Weather } from '@parallel/game-engine';
import { CHUNK_SIZE, DEFAULT_APPEARANCE, GRID_PERIOD, Tile, WORLD_SEED, chunkKey, type Appearance, type BuildingDTO, type ChunkDTO, type ChunkStatus, type PresenceDTO, type TripDTO, type WorldMetaDTO } from '@parallel/shared';
import { chunkBiome, generateChunk, roadLane } from '@parallel/world-generator';
import { get, serverNow } from '../lib/api';
import { bus, useStore } from '../lib/store';
import { TH, TW, VARIANTS, buildGroundAtlas, buildPropTextures, buildingTexture, characterTexture, NPC_LOOKS, tileFrame } from './textures';

const HW = TW / 2;
const OVERLAY_DEPTH = 1e9;
const MIN_ZOOM = 0.3;
const MAX_ZOOM = 2.2;

interface ChunkView {
  key: string;
  cx: number;
  cy: number;
  status: ChunkStatus;
  version: number;
  blitter: Phaser.GameObjects.Blitter;
  objects: Phaser.GameObjects.GameObject[];
  lights: Phaser.GameObjects.Image[];
  buildings: { dto: BuildingDTO; img: Phaser.GameObjects.Image }[];
  roadsX: { y: number; lane: number; x0: number; x1: number }[];
  roadsY: { x: number; lane: number; y0: number; y1: number }[];
  walks: [number, number][];
}

interface Mover {
  sprite: Phaser.GameObjects.Sprite | Phaser.GameObjects.Image;
  label?: Phaser.GameObjects.Text;
  x: number;
  y: number;
  dx: number;
  dy: number;
  speed: number;
  bounds: [number, number];
  axis: 'x' | 'y';
  anim: number;
  walker: boolean;
}

interface PlayerView {
  sprite: Phaser.GameObjects.Sprite;
  label: Phaser.GameObjects.Text;
  trip: TripDTO | null;
  x: number;
  y: number;
  lookKey: string;
}

const hash = (x: number, y: number) => {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
};
const mod = (v: number, m: number) => ((v % m) + m) % m;

const DEV_HOUR = import.meta.env.DEV ? Number(new URLSearchParams(location.search).get('hour') ?? 'x') : NaN;

export class WorldScene extends Phaser.Scene {
  private meta: WorldMetaDTO | null = null;
  private statuses = new Map<string, ChunkStatus>();
  private chunks = new Map<string, ChunkView>();
  private loading = new Set<string>();
  private version = 0;
  private overlay!: Phaser.GameObjects.Rectangle;
  private fog!: Phaser.GameObjects.Rectangle;
  private rain!: Phaser.GameObjects.Graphics;
  private drops: { x: number; y: number; s: number }[] = [];
  private movers: Mover[] = [];
  private players = new Map<string, PlayerView>();
  private me: PlayerView | null = null;
  private selection!: Phaser.GameObjects.Image;
  private lamps = 0;
  private weather: Weather | null = null;
  private dragging = false;
  private dragStart = { x: 0, y: 0, sx: 0, sy: 0 };
  private pinchDist = 0;
  private lastPresence = 0;
  private lastUpdates = 0;
  private lastVisibleCheck = 0;
  private followMe = true;

  constructor() {
    super('world');
  }

  create() {
    buildGroundAtlas(this);
    buildPropTextures(this);
    this.cameras.main.setBackgroundColor('#3a9fd6');
    this.cameras.main.setZoom(1);
    this.input.addPointer(1);
    this.overlay = this.add.rectangle(0, 0, 10, 10, 0xffffff).setOrigin(0).setScrollFactor(0).setDepth(OVERLAY_DEPTH).setBlendMode(Phaser.BlendModes.MULTIPLY);
    this.fog = this.add.rectangle(0, 0, 10, 10, 0xeef3f8, 0).setOrigin(0).setScrollFactor(0).setDepth(OVERLAY_DEPTH + 5e8);
    this.rain = this.add.graphics().setScrollFactor(0).setDepth(OVERLAY_DEPTH + 5e8 + 1);
    this.selection = this.add.image(0, 0, 'ui_select').setOrigin(0.5, 0).setVisible(false).setDepth(OVERLAY_DEPTH - 1);
    this.scale.on('resize', () => this.layoutOverlay());
    this.layoutOverlay();
    this.setupInput();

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
    bus.addEventListener('focus', focus);
    bus.addEventListener('follow', follow);
    bus.addEventListener('refresh-chunks', refresh);
    this.events.once('shutdown', () => {
      bus.removeEventListener('focus', focus);
      bus.removeEventListener('follow', follow);
      bus.removeEventListener('refresh-chunks', refresh);
    });
    void this.loadMeta();
  }

  // ---------------------------------------------------------------- data
  private async loadMeta() {
    try {
      const m = await get<WorldMetaDTO>('/world/meta');
      this.meta = m;
      this.version = m.version;
      for (const c of m.chunks) this.statuses.set(chunkKey(c.cx, c.cy), c.status);
      const me = useStore.getState().me?.profile;
      if (me) this.centerOn(me.location.x, me.location.y, false);
      else this.centerOn(32, 32, false);
      this.updateVisible(true);
    } catch {
      this.time.delayedCall(3000, () => void this.loadMeta());
    }
  }

  private statusOf = (cx: number, cy: number): ChunkStatus => this.statuses.get(chunkKey(cx, cy)) ?? 'wild';

  private async fetchChunks(keys: string[]) {
    const out: ChunkDTO[] = [];
    for (let i = 0; i < keys.length; i += 16) {
      const part = keys.slice(i, i + 16);
      const r = await get<{ chunks: ChunkDTO[] }>(`/world/chunks?keys=${part.join(',')}`);
      if (r) out.push(...r.chunks);
    }
    return out;
  }

  private async reloadChunks(keys: string[]) {
    const list = keys.filter((k) => this.chunks.has(k));
    if (!list.length) return;
    try {
      const dtos = await this.fetchChunks(list);
      for (const d of dtos) {
        this.statuses.set(chunkKey(d.cx, d.cy), d.status);
        this.destroyChunk(chunkKey(d.cx, d.cy));
        this.buildChunk(d);
      }
    } catch {
      /* retry on next poll */
    }
  }

  private visibleChunkRange(margin = 0) {
    const v = this.cameras.main.worldView;
    const pts = [screenToWorld(v.x, v.y), screenToWorld(v.right, v.y), screenToWorld(v.x, v.bottom), screenToWorld(v.right, v.bottom)];
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    return {
      cx0: Math.floor(Math.min(...xs) / CHUNK_SIZE) - margin,
      cx1: Math.floor(Math.max(...xs) / CHUNK_SIZE) + margin,
      cy0: Math.floor(Math.min(...ys) / CHUNK_SIZE) - margin,
      cy1: Math.floor(Math.max(...ys) / CHUNK_SIZE) + margin,
    };
  }

  private updateVisible(force = false) {
    if (!this.meta) return;
    const now = this.time.now;
    if (!force && now - this.lastVisibleCheck < 250) return;
    this.lastVisibleCheck = now;
    const r = this.visibleChunkRange(0);
    const want: string[] = [];
    for (let cy = r.cy0; cy <= r.cy1; cy++) for (let cx = r.cx0; cx <= r.cx1; cx++) want.push(chunkKey(cx, cy));
    // At very low zoom the view could ask for too many chunks; cap work per frame.
    const missing = want.filter((k) => !this.chunks.has(k) && !this.loading.has(k)).slice(0, 12);
    if (missing.length) {
      for (const k of missing) this.loading.add(k);
      void this.fetchChunks(missing)
        .then((dtos) => {
          for (const d of dtos) if (!this.chunks.has(chunkKey(d.cx, d.cy))) this.buildChunk(d);
        })
        .catch(() => undefined)
        .finally(() => missing.forEach((k) => this.loading.delete(k)));
    }
    const keep = this.visibleChunkRange(2);
    for (const [k, c] of this.chunks) if (c.cx < keep.cx0 || c.cx > keep.cx1 || c.cy < keep.cy0 || c.cy > keep.cy1) this.destroyChunk(k);
  }

  private destroyChunk(key: string) {
    const c = this.chunks.get(key);
    if (!c) return;
    c.blitter.destroy();
    c.objects.forEach((o) => o.destroy());
    c.lights.forEach((o) => o.destroy());
    this.chunks.delete(key);
    this.movers = this.movers.filter((m) => {
      const inside = Math.floor(m.x / CHUNK_SIZE) === c.cx && Math.floor(m.y / CHUNK_SIZE) === c.cy;
      if (inside) {
        m.sprite.destroy();
        m.label?.destroy();
      }
      return !inside;
    });
  }

  // ---------------------------------------------------------------- rendering a chunk
  private buildChunk(d: ChunkDTO) {
    const key = chunkKey(d.cx, d.cy);
    this.statuses.set(key, d.status);
    const gen = generateChunk(WORLD_SEED, d.cx, d.cy, this.statusOf);
    const origin = worldToScreen(d.cx * CHUNK_SIZE, d.cy * CHUNK_SIZE);
    const blitter = this.add.blitter(0, 0, 'ground').setDepth(-1e7 + (d.cx + d.cy));
    const view: ChunkView = { key, cx: d.cx, cy: d.cy, status: d.status, version: d.version, blitter, objects: [], lights: [], buildings: [], roadsX: [], roadsY: [], walks: [] };
    // footprint mask so we do not draw props under buildings
    const occupied = new Set<number>();
    for (const b of d.buildings) for (let x = b.x; x < b.x + b.w; x++) for (let y = b.y; y < b.y + b.d; y++) occupied.add(hash(x, y));

    for (let ly = 0; ly < CHUNK_SIZE; ly++) {
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const x = d.cx * CHUNK_SIZE + lx;
        const y = d.cy * CHUNK_SIZE + ly;
        const t = gen.tiles[ly * CHUNK_SIZE + lx]!;
        let frame: string;
        if (t === Tile.ROAD) {
          const rl = roadLane(x, y);
          const road = rl.xRoad && rl.yRoad ? 'cross' : rl.yRoad ? (rl.yLane === 0 ? 'ex' : 'plain') : rl.xLane === 0 ? 'ey' : 'plain';
          frame = tileFrame(t, 0, road);
          if (rl.xRoad && !rl.yRoad && lx === 0) view.roadsX.push({ y, lane: rl.xLane, x0: d.cx * CHUNK_SIZE, x1: d.cx * CHUNK_SIZE + CHUNK_SIZE });
          if (rl.yRoad && !rl.xRoad && ly === 0) view.roadsY.push({ x, lane: rl.yLane, y0: d.cy * CHUNK_SIZE, y1: d.cy * CHUNK_SIZE + CHUNK_SIZE });
        } else {
          frame = tileFrame(t, hash(x, y) % VARIANTS);
          if (t === Tile.SIDEWALK && hash(x, y) % 9 === 0) view.walks.push([x, y]);
        }
        const p = worldToScreen(x, y);
        blitter.create(p.x - HW, p.y, frame);
      }
    }
    void origin;

    // natural & street objects
    for (const o of gen.objects) {
      if (occupied.has(hash(o.x, o.y))) continue;
      const p = worldToScreen(o.x + 0.5, o.y + 0.5);
      const texKey = o.kind === 'oak' || o.kind === 'streettree' ? `prop_${o.kind}` : `prop_${o.kind}`;
      if (!this.textures.exists(texKey)) continue;
      const img = this.add.image(p.x, p.y + 6, texKey).setOrigin(0.5, 1).setDepth(depthOf(o.x + 1, o.y + 1, 50));
      if (o.v % 2 === 1 && o.kind !== 'lamp') img.setFlipX(true);
      view.objects.push(img);
      if (o.kind === 'lamp') {
        const glow = this.add.image(p.x, p.y - 26, 'prop_lamp_glow').setBlendMode(Phaser.BlendModes.ADD).setDepth(OVERLAY_DEPTH + 1 + depthOf(o.x + 1, o.y + 1)).setAlpha(this.lamps);
        view.lights.push(glow);
      }
    }

    // buildings
    for (const b of d.buildings) this.addBuilding(view, b);

    // available plots: a subtle "for sale" outline
    for (const pl of d.plots) {
      if (pl.status !== 'available') continue;
      const p = worldToScreen(pl.x + pl.w / 2, pl.y + pl.h / 2);
      const pin = this.add.image(p.x, p.y, 'ui_pin').setOrigin(0.5, 1).setScale(0.8).setAlpha(0.85).setDepth(depthOf(pl.x + pl.w, pl.y + pl.h, 60));
      pin.setData('plotId', pl.id);
      view.objects.push(pin);
    }
    this.chunks.set(key, view);
    if (d.status === 'developed') this.spawnLife(view);
  }

  private addBuilding(view: ChunkView, b: BuildingDTO) {
    const tex = buildingTexture(this, b.type, b.variant, b.level, b.status === 'construction');
    const p = worldToScreen(b.x, b.y);
    const src = this.textures.get(tex.key).getSourceImage() as HTMLCanvasElement;
    const img = this.add
      .image(p.x, p.y, tex.key)
      .setOrigin(tex.ox / src.width, tex.oy / src.height)
      .setDepth(depthOf(b.x + b.w, b.y + b.d, 10));
    img.setData('buildingId', b.id);
    view.objects.push(img);
    view.buildings.push({ dto: b, img });
    if (tex.lightKey) {
      const l = this.add
        .image(p.x, p.y, tex.lightKey)
        .setOrigin(tex.ox / src.width, tex.oy / src.height)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setDepth(OVERLAY_DEPTH + 1 + depthOf(b.x + b.w, b.y + b.d, 10))
        .setAlpha(this.lamps);
      view.lights.push(l);
    }
  }

  /** Client-side ambient life: cars on roads, pedestrians on sidewalks. Purely visual. */
  private spawnLife(view: ChunkView) {
    const rnd = new Phaser.Math.RandomDataGenerator([view.key]);
    const lowEnd = this.game.loop.actualFps < 40;
    const cars = lowEnd ? 2 : 4;
    for (let i = 0; i < cars; i++) {
      const alongX = rnd.frac() < 0.5 ? view.roadsX.length > 0 : view.roadsY.length === 0;
      if (alongX && view.roadsX.length) {
        const r = rnd.pick(view.roadsX);
        const bus = rnd.frac() < 0.15;
        const img = this.add.image(0, 0, bus ? 'bus_x' : `car_${rnd.between(0, 6)}_x`).setOrigin(0.5, 0.75);
        this.movers.push({ sprite: img, x: rnd.between(r.x0, r.x1 - 1), y: r.y + 0.5, dx: r.lane === 0 ? -1 : 1, dy: 0, speed: bus ? 1.6 : rnd.realInRange(2, 3.4), bounds: [r.x0, r.x1], axis: 'x', anim: 0, walker: false });
      } else if (view.roadsY.length) {
        const r = rnd.pick(view.roadsY);
        const img = this.add.image(0, 0, `car_${rnd.between(0, 6)}_y`).setOrigin(0.5, 0.75);
        this.movers.push({ sprite: img, x: r.x + 0.5, y: rnd.between(r.y0, r.y1 - 1), dx: 0, dy: r.lane === 0 ? 1 : -1, speed: rnd.realInRange(2, 3.4), bounds: [r.y0, r.y1], axis: 'y', anim: 0, walker: false });
      }
    }
    const walkers = lowEnd ? 2 : 5;
    for (let i = 0; i < walkers && view.walks.length; i++) {
      const [x, y] = rnd.pick(view.walks);
      const look = NPC_LOOKS[rnd.between(0, NPC_LOOKS.length - 1)]!;
      const key = characterTexture(this, look);
      const s = this.add.sprite(0, 0, key, 0).setOrigin(0.5, 0.95).setScale(0.75);
      const alongX = mod(y, GRID_PERIOD) === 0 || mod(y, GRID_PERIOD) === 3;
      const axis = alongX ? 'x' : 'y';
      const base = axis === 'x' ? view.cx * CHUNK_SIZE : view.cy * CHUNK_SIZE;
      this.movers.push({ sprite: s, x: x + 0.5, y: y + 0.5, dx: axis === 'x' ? (rnd.frac() < 0.5 ? 1 : -1) : 0, dy: axis === 'y' ? (rnd.frac() < 0.5 ? 1 : -1) : 0, speed: rnd.realInRange(0.5, 0.9), bounds: [base, base + CHUNK_SIZE], axis, anim: rnd.frac() * 10, walker: true });
    }
  }

  // ---------------------------------------------------------------- players
  private ensurePlayer(id: string, name: string, look: Appearance, isMe: boolean): PlayerView {
    const key = characterTexture(this, look);
    let pv = isMe ? this.me : this.players.get(id);
    if (pv && pv.lookKey !== key) {
      pv.sprite.setTexture(key, 0);
      pv.lookKey = key;
    }
    if (!pv) {
      const sprite = this.add.sprite(0, 0, key, 0).setOrigin(0.5, 0.95);
      const label = this.add
        .text(0, 0, name, { fontFamily: 'system-ui, sans-serif', fontSize: '11px', color: '#ffffff', backgroundColor: isMe ? '#6c5ce7cc' : '#1d1b3a99', padding: { x: 4, y: 1 } })
        .setOrigin(0.5, 1)
        .setResolution(2);
      pv = { sprite, label, trip: null, x: 0, y: 0, lookKey: key };
      if (isMe) this.me = pv;
      else this.players.set(id, pv);
    }
    pv.label.setText(name);
    return pv;
  }

  private placePlayer(pv: PlayerView, now: number, dt: number) {
    let x = pv.x;
    let y = pv.y;
    let moving = false;
    if (pv.trip && now < pv.trip.arriveAt) {
      const t = Math.max(0, Math.min(1, (now - pv.trip.departAt) / (pv.trip.arriveAt - pv.trip.departAt)));
      const p = pointAlong(pv.trip.path, t);
      x = p.x + 0.5;
      y = p.y + 0.5;
      moving = true;
      pv.sprite.setFlipX(p.dx - p.dy < 0);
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
    const p = worldToScreen(x, y);
    pv.sprite.setPosition(p.x, p.y).setDepth(depthOf(x + 0.5, y + 0.5, 70));
    pv.label.setPosition(p.x, p.y - 46).setDepth(OVERLAY_DEPTH + 4e8);
    const frame = moving ? Math.floor(now / 160) % 4 : 0;
    pv.sprite.setFrame(frame);
    void dt;
    return { x, y };
  }

  private async pollPresence() {
    const v = this.cameras.main.worldView;
    const a = screenToWorld(v.centerX, v.centerY);
    try {
      const r = await get<{ players: PresenceDTO[] }>(`/world/presence?x0=${Math.floor(a.x - 48)}&y0=${Math.floor(a.y - 48)}&x1=${Math.floor(a.x + 48)}&y1=${Math.floor(a.y + 48)}`);
      const seen = new Set<string>();
      for (const p of r.players) {
        seen.add(p.publicId);
        const pv = this.ensurePlayer(p.publicId, p.name, p.appearance ?? DEFAULT_APPEARANCE, false);
        pv.x = p.x + 0.5;
        pv.y = p.y + 0.5;
        pv.trip = p.trip;
        pv.sprite.setData('publicId', p.publicId);
      }
      for (const [id, pv] of this.players)
        if (!seen.has(id)) {
          pv.sprite.destroy();
          pv.label.destroy();
          this.players.delete(id);
        }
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
      for (const c of meta.chunks) this.statuses.set(chunkKey(c.cx, c.cy), c.status);
      this.meta = meta;
      await this.reloadChunks(r.changed);
    } catch {
      /* ignore */
    }
  }

  // ---------------------------------------------------------------- input
  private setupInput() {
    const cam = this.cameras.main;
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      this.dragging = false;
      this.dragStart = { x: p.x, y: p.y, sx: cam.scrollX, sy: cam.scrollY };
    });
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      const p1 = this.input.pointer1;
      const p2 = this.input.pointer2;
      if (p1.isDown && p2.isDown) {
        const dist = Phaser.Math.Distance.Between(p1.x, p1.y, p2.x, p2.y);
        if (this.pinchDist > 0) this.zoomBy(dist / this.pinchDist, (p1.x + p2.x) / 2, (p1.y + p2.y) / 2);
        this.pinchDist = dist;
        this.dragging = true;
        return;
      }
      this.pinchDist = 0;
      if (!p.isDown) return;
      const dx = p.x - this.dragStart.x;
      const dy = p.y - this.dragStart.y;
      if (!this.dragging && Math.hypot(dx, dy) > 8) this.dragging = true;
      if (this.dragging) {
        this.followMe = false;
        cam.setScroll(this.dragStart.sx - dx / cam.zoom, this.dragStart.sy - dy / cam.zoom);
      }
    });
    this.input.on('pointerup', (p: Phaser.Input.Pointer) => {
      this.pinchDist = 0;
      if (!this.dragging) this.tap(p.worldX, p.worldY);
      this.dragging = false;
    });
    this.input.on('wheel', (_p: Phaser.Input.Pointer, _o: unknown, _dx: number, dy: number) => {
      this.zoomBy(dy > 0 ? 0.9 : 1.1, this.input.activePointer.x, this.input.activePointer.y);
    });
  }

  private zoomBy(f: number, sx: number, sy: number) {
    const cam = this.cameras.main;
    const before = cam.getWorldPoint(sx, sy);
    cam.setZoom(Phaser.Math.Clamp(cam.zoom * f, MIN_ZOOM, MAX_ZOOM));
    const after = cam.getWorldPoint(sx, sy);
    cam.scrollX += before.x - after.x;
    cam.scrollY += before.y - after.y;
  }

  private centerOn(x: number, y: number, smooth: boolean) {
    const p = worldToScreen(x + 0.5, y + 0.5);
    if (smooth) this.cameras.main.pan(p.x, p.y, 500, 'Sine.easeInOut');
    else this.cameras.main.centerOn(p.x, p.y);
  }

  /** Pick the front-most building whose visible pixels are under the tap, else a plot pin, else a player. */
  private tap(wx: number, wy: number) {
    let best: { id: number; depth: number; b: BuildingDTO } | null = null;
    for (const c of this.chunks.values())
      for (const { dto, img } of c.buildings) {
        const bnd = img.getBounds();
        if (!bnd.contains(wx, wy)) continue;
        const lx = Math.floor((wx - bnd.x) / img.scaleX);
        const ly = Math.floor((wy - bnd.y) / img.scaleY);
        const alpha = this.textures.getPixelAlpha(lx, ly, img.texture.key);
        if ((alpha ?? 0) < 40) continue;
        if (!best || img.depth > best.depth) best = { id: dto.id, depth: img.depth, b: dto };
      }
    if (best) {
      const p = worldToScreen(best.b.x, best.b.y);
      this.selection.setPosition(p.x, p.y).setVisible(true).setScale((best.b.w + best.b.d) / 2);
      this.tweens.add({ targets: this.selection, alpha: { from: 1, to: 0.4 }, yoyo: true, duration: 400, repeat: 2 });
      useStore.getState().open({ kind: 'building', id: best.id });
      return;
    }
    for (const c of this.chunks.values())
      for (const o of c.objects) {
        const img = o as Phaser.GameObjects.Image;
        const plotId = img.getData?.('plotId') as number | undefined;
        if (plotId && img.getBounds().contains(wx, wy)) {
          useStore.getState().open({ kind: 'plot', id: plotId });
          return;
        }
      }
    for (const [id, pv] of this.players)
      if (pv.sprite.getBounds().contains(wx, wy)) {
        useStore.getState().open({ kind: 'player', publicId: id });
        return;
      }
    this.selection.setVisible(false);
    // Tap on empty land: show the tile (for wild territory expansion info).
    const w = screenToWorld(wx, wy);
    const cx = Math.floor(w.x / CHUNK_SIZE);
    const cy = Math.floor(w.y / CHUNK_SIZE);
    if (this.statusOf(cx, cy) !== 'developed') useStore.getState().open({ kind: 'screen', screen: 'territory', param: `${cx}:${cy}` });
  }

  // ---------------------------------------------------------------- atmosphere
  private layoutOverlay() {
    const { width, height } = this.scale;
    this.overlay.setSize(width, height);
    this.fog.setSize(width, height);
  }

  private updateAtmosphere(now: number) {
    const dayMs = this.meta?.dayLengthMs ?? 2 * 3600_000;
    let clk = gameClock(now, dayMs, this.meta?.epoch);
    // Dev-only visual QA: ?hour=12 pins the displayed time of day. Never affects game logic (server-side).
    if (Number.isFinite(DEV_HOUR)) clk = gameClock(now + (((DEV_HOUR - clk.hour + 24) % 24) * dayMs) / 24, dayMs, this.meta?.epoch);
    const [r, g, b] = ambientTint(clk.hour);
    this.overlay.setFillStyle(Phaser.Display.Color.GetColor(r, g, b));
    const lamps = clk.lamps;
    if (Math.abs(lamps - this.lamps) > 0.01) {
      this.lamps = lamps;
      for (const c of this.chunks.values()) for (const l of c.lights) l.setAlpha(lamps);
    }
    const cam = this.cameras.main;
    const w = screenToWorld(cam.midPoint.x, cam.midPoint.y);
    const cx = Math.floor(w.x / CHUNK_SIZE);
    const cy = Math.floor(w.y / CHUNK_SIZE);
    this.weather = weatherAt(WORLD_SEED, cx, cy, chunkBiome(WORLD_SEED, cx, cy), now);
    const k = this.weather.kind;
    const intensity = this.weather.intensity;
    this.fog.setFillStyle(0xeef3f8, k === 'fog' ? 0.35 * intensity : k === 'storm' ? 0.1 : 0);
    if (k === 'storm' && Math.random() < 0.002) this.cameras.main.flash(120, 255, 255, 255);
    bus.dispatchEvent(new CustomEvent('clock', { detail: { hour: clk.hour, minute: clk.minute, phase: clk.phase, weather: k } }));
  }

  private updateRain(dt: number) {
    const k = this.weather?.kind;
    const falling = k === 'rain' || k === 'storm' || k === 'snow';
    this.rain.clear();
    if (!falling) {
      this.drops.length = 0;
      return;
    }
    const { width, height } = this.scale;
    const target = Math.floor((k === 'storm' ? 220 : 120) * (this.weather?.intensity ?? 0.5));
    while (this.drops.length < target) this.drops.push({ x: Math.random() * width, y: Math.random() * height, s: 0.6 + Math.random() * 0.8 });
    const snow = k === 'snow';
    this.rain.lineStyle(snow ? 0 : 1, 0xcfe6ff, 0.6);
    this.rain.fillStyle(0xffffff, 0.9);
    for (const d of this.drops) {
      d.y += (snow ? 40 : 520) * d.s * dt;
      d.x += (snow ? Math.sin(d.y / 30) * 20 : -60) * dt;
      if (d.y > height) {
        d.y = -10;
        d.x = Math.random() * width;
      }
      if (snow) this.rain.fillRect(d.x, d.y, 2 * d.s, 2 * d.s);
      else this.rain.lineBetween(d.x, d.y, d.x - 3, d.y + 10 * d.s);
    }
  }

  // ---------------------------------------------------------------- loop
  override update(time: number, deltaMs: number) {
    const dt = Math.min(0.1, deltaMs / 1000);
    const now = serverNow();
    this.updateVisible();
    this.updateAtmosphere(now);
    this.updateRain(dt);

    for (const m of this.movers) {
      if (m.axis === 'x') {
        m.x += m.dx * m.speed * dt;
        if (m.x < m.bounds[0]) m.x = m.bounds[1] - 0.01;
        if (m.x >= m.bounds[1]) m.x = m.bounds[0];
      } else {
        m.y += m.dy * m.speed * dt;
        if (m.y < m.bounds[0]) m.y = m.bounds[1] - 0.01;
        if (m.y >= m.bounds[1]) m.y = m.bounds[0];
      }
      const p = worldToScreen(m.x, m.y);
      m.sprite.setPosition(p.x, p.y).setDepth(depthOf(m.x + 0.5, m.y + 0.5, m.walker ? 65 : 40));
      if (m.walker) {
        m.anim += dt * 6;
        (m.sprite as Phaser.GameObjects.Sprite).setFrame(Math.floor(m.anim) % 4);
        m.sprite.setFlipX(m.dx - m.dy < 0);
      } else m.sprite.setFlipX(m.axis === 'x' ? m.dx < 0 : m.dy > 0);
    }

    const me = useStore.getState().me;
    if (me?.profile) {
      const pv = this.ensurePlayer('me', me.profile.name, me.profile.appearance, true);
      if (me.trip?.id !== pv.trip?.id || !pv.trip) {
        pv.trip = me.trip && me.trip.arriveAt > now ? me.trip : null;
        if (!pv.trip) {
          pv.x = me.profile.location.x + 0.5;
          pv.y = me.profile.location.y + 0.5;
        }
      }
      const pos = this.placePlayer(pv, now, dt);
      if (this.followMe && pv.trip) {
        const p = worldToScreen(pos.x, pos.y);
        const cam = this.cameras.main;
        cam.centerOn(Phaser.Math.Linear(cam.midPoint.x, p.x, 0.08), Phaser.Math.Linear(cam.midPoint.y, p.y, 0.08));
      }
    }
    for (const pv of this.players.values()) this.placePlayer(pv, now, dt);

    if (time - this.lastPresence > 15_000) {
      this.lastPresence = time;
      void this.pollPresence();
    }
    if (time - this.lastUpdates > 20_000) {
      this.lastUpdates = time;
      if (this.meta) void this.pollUpdates();
    }
  }
}

export const TILE_SIZE = { TW, TH };
