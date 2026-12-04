import { Hono } from 'hono';
import { accruedIncome } from '@parallel/economy';
import { CHUNK_SIZE, DEFAULT_APPEARANCE, ErrorCode, GAME_EPOCH_MS, GENERATOR_VERSION, TravelSchema, WORLD_SEED, getBuilding, parseChunkKey, type Appearance, type BuildingDTO, type ChunkDTO, type CityDTO, type PlotDTO, type PresenceDTO, type WorldMetaDTO } from '@parallel/shared';
import type { Db } from '@parallel/database';
import { chunkOf, isNovaChunk, resolveTile, travelCost } from '@parallel/world-generator';
import type { AppEnv } from '../env';
import { idempotencyKey, intParam, loadPlayer, parseBody, rateLimit, requireActive, requireUser } from '../lib/context';
import { assertFound, fail } from '../lib/errors';
import { itemQty, json, userWallet } from '../lib/game';
import { SINK, Tx } from '../lib/tx';
import { entranceOf, getBuildingRow, planRoute, statusLookup } from '../lib/world';
import { tripDTO } from './me';
import { finalizeDueProjects } from '../services/projects';

export const world = new Hono<AppEnv>();

const OWNER_NAME_SQL = `CASE b.owner_type
  WHEN 'user' THEN (SELECT name FROM player_profiles WHERE user_id = b.owner_id)
  WHEN 'org' THEN (SELECT name FROM organizations WHERE id = b.owner_id)
  WHEN 'city' THEN (SELECT name FROM cities WHERE id = b.owner_id)
  ELSE NULL END`;

interface BRow {
  id: number;
  type: string;
  x: number;
  y: number;
  w: number;
  d: number;
  variant: number;
  level: number;
  status: BuildingDTO['status'];
  name: string | null;
  owner_type: BuildingDTO['owner']['type'];
  owner_id: number;
  owner_name: string | null;
  plot_id: number | null;
  build_complete_at: number | null;
  project_id: number | null;
  req: number | null;
  got: number | null;
  p_status: string | null;
  p_started: number | null;
  p_complete: number | null;
  hq: number | null;
}

const BUILDING_SELECT = `SELECT b.id, b.type, b.x, b.y, b.w, b.d, b.variant, b.level, b.status, b.name, b.owner_type, b.owner_id, b.plot_id,
  b.build_complete_at, b.project_id, ${OWNER_NAME_SQL} AS owner_name,
  (SELECT SUM(required) FROM project_requirements WHERE project_id = b.project_id) AS req,
  (SELECT SUM(contributed) FROM project_requirements WHERE project_id = b.project_id) AS got,
  p.status AS p_status, p.build_started_at AS p_started, p.complete_at AS p_complete,
  (SELECT 1 FROM organizations WHERE hq_building_id = b.id AND status = 'active') AS hq
  FROM buildings b LEFT JOIN construction_projects p ON p.id = b.project_id`;

export function toBuildingDTO(r: BRow, now: number): BuildingDTO {
  let progress: number | undefined;
  if (r.status === 'construction') {
    const fund = r.req ? Math.min(1, (r.got ?? 0) / r.req) : 0;
    const build = r.p_status === 'building' && r.p_started && r.p_complete ? Math.min(1, (now - r.p_started) / Math.max(1, r.p_complete - r.p_started)) : 0;
    progress = fund * 0.5 + build * 0.5;
  }
  return {
    id: r.id,
    type: r.type,
    x: r.x,
    y: r.y,
    w: r.w,
    d: r.d,
    variant: r.variant,
    level: r.level,
    status: r.status,
    name: r.name,
    owner: { type: r.owner_type, id: r.owner_id, name: r.owner_name },
    plotId: r.plot_id,
    buildCompleteAt: r.p_complete ?? r.build_complete_at,
    progress,
    projectId: r.project_id,
    ...(r.hq ? { hq: true } : {}),
  };
}

export async function cityList(db: Db): Promise<CityDTO[]> {
  const rows = await db
    .prepare(
      `SELECT c.*, (SELECT name FROM player_profiles WHERE user_id = c.founder_user_id) AS founder_name,
        (SELECT name FROM player_profiles WHERE user_id = c.mayor_user_id) AS mayor_name,
        (SELECT COUNT(*) FROM world_chunks WHERE city_id = c.id AND status = 'developed') AS chunks
       FROM cities c WHERE c.status = 'active' ORDER BY c.id LIMIT 500`,
    )
    .all<{ id: number; name: string; coat: string; founder_name: string | null; mayor_name: string | null; tax_bp: number; population: number; chunks: number; created_at: number; description: string; is_system: number }>();
  return rows.results.map((r) => ({
    id: r.id,
    name: r.name,
    coat: json(r.coat, { shape: 0, primary: 0, secondary: 1, symbol: 0 }),
    founderName: r.founder_name,
    mayorName: r.mayor_name,
    taxBp: r.tax_bp,
    population: r.population,
    chunks: r.chunks,
    createdAt: r.created_at,
    description: r.description,
    isSystem: r.is_system === 1,
  }));
}

world.get('/meta', async (c) => {
  const db = c.var.db;
  await finalizeDueProjects(db, c.var.now, 3);
  const [ws, chunks] = await db.batch([
    db.prepare('SELECT version FROM world_state WHERE id = 1'),
    db.prepare("SELECT cx, cy, status, city_id, version, project_id FROM world_chunks WHERE status <> 'wild' LIMIT 20000"),
  ]);
  const body: WorldMetaDTO = {
    seed: WORLD_SEED,
    generatorVersion: GENERATOR_VERSION,
    epoch: GAME_EPOCH_MS,
    dayLengthMs: c.var.cfg.dayLengthMinutes * 60_000,
    version: (ws!.results[0] as { version: number }).version,
    chunks: (chunks!.results as { cx: number; cy: number; status: 'developed'; city_id: number | null; version: number; project_id: number | null }[]).map((r) => ({
      cx: r.cx,
      cy: r.cy,
      status: r.status,
      cityId: r.city_id,
      version: r.version,
      projectId: r.project_id,
    })),
    cities: await cityList(db),
    serverTime: c.var.now,
  };
  return c.json(body);
});

world.get('/updates', async (c) => {
  const since = Number(c.req.query('since') ?? 0);
  const db = c.var.db;
  const [ws, ch] = await db.batch([
    db.prepare('SELECT version FROM world_state WHERE id = 1'),
    db.prepare('SELECT DISTINCT cx, cy FROM chunk_changes WHERE world_version > ? ORDER BY world_version LIMIT 300').bind(Number.isFinite(since) ? since : 0),
  ]);
  const version = (ws!.results[0] as { version: number }).version;
  return c.json({ version, resync: version - since > 2000, changed: (ch!.results as { cx: number; cy: number }[]).map((r) => `${r.cx}:${r.cy}`) });
});

world.get('/chunks', async (c) => {
  const keys = (c.req.query('keys') ?? '').split(',').filter(Boolean).slice(0, 16);
  const coords = keys.map(parseChunkKey).filter((k): k is [number, number] => k !== null);
  if (!coords.length) fail(ErrorCode.BAD_REQUEST, 'keys required');
  const db = c.var.db;
  const now = c.var.now;
  const where = coords.map(() => '(cx = ? AND cy = ?)').join(' OR ');
  const params = coords.flat();
  const metaRows = await db.prepare(`SELECT cx, cy, status, city_id, version FROM world_chunks WHERE ${where}`).bind(...params).all<{ cx: number; cy: number; status: ChunkDTO['status']; city_id: number | null; version: number }>();
  const meta = new Map(metaRows.results.map((r) => [`${r.cx}:${r.cy}`, r]));
  const etag = `W/"c${coords.map(([x, y]) => `${x}:${y}:${meta.get(`${x}:${y}`)?.version ?? 0}`).join(',')}"`;
  if (c.req.header('if-none-match') === etag) return c.body(null, 304, { ETag: etag });
  const bwhere = coords.map(() => '(b.cx = ? AND b.cy = ?)').join(' OR ');
  const [bRows, pRows] = await db.batch([
    db.prepare(`${BUILDING_SELECT} WHERE ${bwhere}`).bind(...params),
    db
      .prepare(
        `SELECT p.id, p.cx, p.cy, p.x, p.y, p.w, p.h, p.price, p.status, p.city_id, p.owner_type, p.owner_id,
          CASE p.owner_type WHEN 'user' THEN (SELECT name FROM player_profiles WHERE user_id = p.owner_id)
            WHEN 'org' THEN (SELECT name FROM organizations WHERE id = p.owner_id)
            WHEN 'city' THEN (SELECT name FROM cities WHERE id = p.owner_id) END AS owner_name,
          (SELECT id FROM buildings WHERE plot_id = p.id) AS building_id
         FROM land_plots p WHERE ${coords.map(() => '(p.cx = ? AND p.cy = ?)').join(' OR ')}`,
      )
      .bind(...params),
  ]);
  const out: ChunkDTO[] = coords.map(([cx, cy]) => {
    const m = meta.get(`${cx}:${cy}`);
    return { cx, cy, status: m?.status ?? 'wild', cityId: m?.city_id ?? null, version: m?.version ?? 0, buildings: [], plots: [] };
  });
  const byKey = new Map(out.map((o) => [`${o.cx}:${o.cy}`, o]));
  for (const r of bRows!.results as unknown as (BRow & { cx?: number })[]) {
    const k = `${Math.floor(r.x / CHUNK_SIZE)}:${Math.floor(r.y / CHUNK_SIZE)}`;
    byKey.get(k)?.buildings.push(toBuildingDTO(r, now));
  }
  for (const r of pRows!.results as { id: number; cx: number; cy: number; x: number; y: number; w: number; h: number; price: number; status: PlotDTO['status']; city_id: number | null; owner_type: 'user' | 'org' | 'city' | null; owner_id: number | null; owner_name: string | null; building_id: number | null }[]) {
    byKey.get(`${r.cx}:${r.cy}`)?.plots.push({
      id: r.id,
      x: r.x,
      y: r.y,
      w: r.w,
      h: r.h,
      price: r.price,
      status: r.status,
      cityId: r.city_id,
      owner: r.owner_type && r.owner_id !== null ? { type: r.owner_type, id: r.owner_id, name: r.owner_name } : null,
      buildingId: r.building_id,
    });
  }
  return c.json({ chunks: out }, 200, { ETag: etag, 'Cache-Control': 'private, no-cache' });
});

world.get('/presence', async (c) => {
  requireUser(c);
  const q = (k: string) => Number(c.req.query(k));
  const [x0, y0, x1, y1] = [q('x0'), q('y0'), q('x1'), q('y1')];
  if (![x0, y0, x1, y1].every(Number.isFinite) || x1 - x0 > 256 || y1 - y0 > 256) fail(ErrorCode.BAD_REQUEST, 'bad bounds');
  const rows = await c.var.db
    .prepare(
      `SELECT p.public_id, p.name, p.pos_x, p.pos_y, a.data AS appearance, t.id AS trip_id, t.mode, t.path, t.depart_at, t.arrive_at, t.to_building_id
       FROM player_profiles p
       LEFT JOIN character_appearance a ON a.user_id = p.user_id
       LEFT JOIN player_settings s ON s.user_id = p.user_id
       LEFT JOIN player_trips t ON t.user_id = p.user_id AND t.status = 'active' AND t.arrive_at > ?
       WHERE p.last_active_at > ? AND p.user_id <> ? AND p.pos_x BETWEEN ? AND ? AND p.pos_y BETWEEN ? AND ?
         AND COALESCE(json_extract(s.data, '$.privacy'), 'public') <> 'private'
       ORDER BY p.last_active_at DESC LIMIT 40`,
    )
    .bind(c.var.now, c.var.now - 15 * 60_000, c.var.user!.id, x0 - 40, x1 + 40, y0 - 40, y1 + 40)
    .all<{ public_id: string; name: string; pos_x: number; pos_y: number; appearance: string | null; trip_id: number | null; mode: string; path: string; depart_at: number; arrive_at: number; to_building_id: number | null }>();
  const players: PresenceDTO[] = rows.results.map((r) => ({
    publicId: r.public_id,
    name: r.name,
    appearance: json<Appearance>(r.appearance, DEFAULT_APPEARANCE),
    x: r.pos_x,
    y: r.pos_y,
    trip: r.trip_id ? tripDTO({ id: r.trip_id, mode: r.mode, path: r.path, depart_at: r.depart_at, arrive_at: r.arrive_at, to_building_id: r.to_building_id } as never) : null,
  }));
  return c.json({ players });
});

world.get('/buildings/:id', async (c) => {
  const id = intParam(c, 'id');
  const db = c.var.db;
  const now = c.var.now;
  await finalizeDueProjects(db, now, 3);
  const r = assertFound(await db.prepare(`${BUILDING_SELECT} WHERE b.id = ?`).bind(id).first<BRow>(), 'building');
  const dto = toBuildingDTO(r, now);
  const def = getBuilding(r.type);
  const row = assertFound(await getBuildingRow(db, id));
  const extra: Record<string, unknown> = {};
  if (def?.income && r.status === 'active') extra.incomeReady = accruedIncome(def.income.pcPerHour * row.level, def.income.capHours, row.income_collected_at ?? row.created_at, now);
  if (def?.recipes) {
    const batch = await db.prepare("SELECT id, recipe_id, cycles, outputs, started_at, complete_at FROM production_batches WHERE building_id = ? AND status = 'running'").bind(id).first<{ id: number; recipe_id: string; cycles: number; outputs: string; started_at: number; complete_at: number }>();
    extra.batch = batch ? { id: batch.id, recipeId: batch.recipe_id, cycles: batch.cycles, outputs: json(batch.outputs, {}), startedAt: batch.started_at, completeAt: batch.complete_at } : null;
  }
  const lookup = await statusLookup(db, row.cx - 1, row.cy - 1, row.cx + 1, row.cy + 1);
  extra.entrance = entranceOf(row, lookup);
  if (r.owner_type === 'org') {
    // The owner's public pitch, so visitors know who works here and whether they hire.
    const o = await db
      .prepare("SELECT id, name, tagline, recruiting, hiring, about_hidden FROM organizations WHERE id = ? AND status = 'active'")
      .bind(r.owner_id)
      .first<{ id: number; name: string; tagline: string; recruiting: number; hiring: string; about_hidden: number }>();
    if (o) extra.org = { id: o.id, name: o.name, tagline: o.about_hidden ? '' : o.tagline, recruiting: o.recruiting === 1, hiring: json<string[]>(o.hiring, []) };
  }
  if (r.owner_type === 'user') {
    const vis = await db.prepare('SELECT visibility FROM interiors WHERE owner_user_id = ? AND building_id = ?').bind(r.owner_id, id).first<{ visibility: string }>();
    extra.interiorVisibility = vis?.visibility ?? null;
  }
  return c.json({ building: dto, ...extra });
});

// ---------------- Travel ----------------

export const travel = new Hono<AppEnv>();

/** A tile you can stand on: in the known world, not water, not inside a building. */
async function openTile(db: Db, x: number, y: number): Promise<[number, number]> {
  const [cx, cy] = chunkOf(x, y);
  const known = isNovaChunk(cx, cy) || !!(await db.prepare('SELECT 1 AS k FROM world_chunks WHERE cx = ? AND cy = ?').bind(cx, cy).first());
  if (!known) fail(ErrorCode.BAD_REQUEST, 'That place is beyond the known world');
  const lookup = await statusLookup(db, cx, cy, cx, cy);
  if (!Number.isFinite(travelCost(resolveTile(WORLD_SEED, x, y, lookup).tile, false))) fail(ErrorCode.BAD_REQUEST, 'You cannot stand there');
  const inside = await db.prepare('SELECT 1 AS k FROM buildings WHERE ? BETWEEN x AND x + w - 1 AND ? BETWEEN y AND y + d - 1 AND cx BETWEEN ? AND ? AND cy BETWEEN ? AND ?').bind(x, y, cx - 1, cx, cy - 1, cy).first();
  if (inside) fail(ErrorCode.BAD_REQUEST, 'That is inside a building — go to the building instead');
  return [x, y];
}

const VEHICLE_ITEM: Record<string, string> = { bicycle: 'vehicle_bicycle', scooter: 'vehicle_scooter', car: 'vehicle_car', truck: 'vehicle_truck' };

travel.post('/', async (c) => {
  requireActive(c);
  rateLimit(`travel:${c.var.user!.id}`, 30, c.var.now);
  const body = await parseBody(c, TravelSchema);
  const db = c.var.db;
  const now = c.var.now;
  const cfg = c.var.cfg;
  const p = await loadPlayer(c);
  if (p.trip) fail(ErrorCode.TRAVELING, 'You are already on the way');
  let target: [number, number];
  let buildingId: number | null = null;
  if (body.buildingId) {
    const b = assertFound(await getBuildingRow(db, body.buildingId), 'building');
    if (p.profile.location_building_id === b.id) fail(ErrorCode.BAD_REQUEST, 'You are already here');
    target = entranceOf(b, await statusLookup(db, b.cx - 1, b.cy - 1, b.cx + 1, b.cy + 1));
    buildingId = b.id;
  } else if (body.plotId) {
    const pl = assertFound(await db.prepare('SELECT x, y FROM land_plots WHERE id = ?').bind(body.plotId).first<{ x: number; y: number }>(), 'plot');
    target = [pl.x + 1, pl.y + 4];
  } else if (body.x !== undefined && body.y !== undefined) {
    target = await openTile(db, body.x, body.y);
  } else return fail(ErrorCode.BAD_REQUEST, 'buildingId, plotId or x/y required');
  if (cfg.teleportTravel) {
    // Instant travel: the character disappears here and appears at the destination. Free, no vehicle needed.
    const from: [number, number] = [p.profile.pos_x, p.profile.pos_y];
    await db
      .prepare('UPDATE player_profiles SET pos_x = ?, pos_y = ?, location_building_id = ?, pos_at = ?, last_active_at = ?, updated_at = ? WHERE user_id = ?')
      .bind(target[0], target[1], buildingId, now, now, now, p.user.id)
      .run();
    return c.json({ trip: null, teleport: { from, to: target, buildingId, at: now }, fare: 0, fallback: false });
  }
  const mode = body.mode;
  if (VEHICLE_ITEM[mode] && (await itemQty(db, 'user', p.user.id, VEHICLE_ITEM[mode]!)) < 1 && !(mode === 'car' && (await itemQty(db, 'user', p.user.id, 'reward_vehicle_gold_car')) > 0))
    fail(ErrorCode.INSUFFICIENT_ITEMS, 'You do not own this vehicle');
  const vehicle = mode !== 'walk' && mode !== 'bicycle';
  const route = await planRoute(db, [p.profile.pos_x, p.profile.pos_y], target, vehicle);
  const ms = Math.max(2000, route.tiles * cfg.travelMsPerTile[mode]);
  const fare = mode === 'bus' ? cfg.busFare : mode === 'taxi' ? Math.max(5, route.tiles * cfg.taxiFarePerTile) : 0;
  const tx = new Tx(db, now);
  tx.sql(
    "INSERT INTO player_trips (user_id, mode, path, to_building_id, to_x, to_y, depart_at, arrive_at, fare, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')",
    p.user.id, mode, JSON.stringify(route.points), buildingId, target[0], target[1], now, now + ms, fare,
  );
  tx.sql('UPDATE player_profiles SET location_building_id = NULL, updated_at = ? WHERE user_id = ?', now, p.user.id);
  if (fare > 0) tx.transfer({ from: userWallet(p.user.id), to: SINK, amount: fare, type: 'transport_fare', key: idempotencyKey(c, 'fare'), initiator: p.user.id, memo: mode });
  await tx.commit({ onUnique: ErrorCode.TRAVELING, message: 'You are already on the way' });
  const trip = await db.prepare("SELECT * FROM player_trips WHERE user_id = ? AND status = 'active'").bind(p.user.id).first();
  return c.json({ trip: tripDTO(trip as never), fare, fallback: route.fallback });
});
