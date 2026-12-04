import { Hono } from 'hono';
import { z } from 'zod';
import { CoatSchema, CityTaxSchema, ErrorCode, FoundCitySchema, WORLD_SEED } from '@parallel/shared';
import { chunkBiome, isNovaChunk } from '@parallel/world-generator';
import type { AppEnv } from '../env';
import { idempotencyKey, intParam, loadPlayer, parseBody, rateLimit, requireActive, requireFlag, requireUser } from '../lib/context';
import { assertFound, fail } from '../lib/errors';
import { cityWallet, json, userWallet } from '../lib/game';
import { SINK, Tx } from '../lib/tx';
import { cityList } from './world';

export const cities = new Hono<AppEnv>();

/** Minimum Chebyshev distance (in chunks) between a new city and any developed/developing land. */
export const CITY_MIN_DISTANCE = 3;

cities.get('/', async (c) => c.json({ items: await cityList(c.var.db) }));

cities.get('/:id', async (c) => {
  const id = intParam(c, 'id');
  const db = c.var.db;
  const all = await cityList(db);
  const city = assertFound(all.find((x) => x.id === id), 'city');
  const [hist, w, mayorOrgs, top] = await db.batch([
    db.prepare('SELECT kind, data, created_at FROM city_history WHERE city_id = ? ORDER BY id DESC LIMIT 40').bind(id),
    db.prepare("SELECT balance FROM wallets WHERE owner_type = 'city' AND owner_id = ? AND kind = 'main'").bind(id),
    db.prepare("SELECT id, name, type FROM organizations WHERE city_id = ? AND status = 'active' ORDER BY reputation DESC LIMIT 10").bind(id),
    db.prepare("SELECT cx, cy, status FROM world_chunks WHERE city_id = ? ORDER BY developed_at LIMIT 200").bind(id),
  ]);
  const viewer = c.var.user?.id ?? 0;
  const member = viewer ? await db.prepare('SELECT role FROM city_members WHERE user_id = ? AND city_id = ?').bind(viewer, id).first<{ role: string }>() : null;
  return c.json({
    city: { ...city, treasury: (w!.results[0] as { balance: number } | undefined)?.balance ?? 0 },
    history: (hist!.results as { data: string }[]).map((h) => ({ ...h, data: json(h.data, {}) })),
    organizations: mayorOrgs!.results,
    chunks: top!.results,
    myRole: member?.role ?? null,
  });
});

/** Found a new city on wild land far enough from other settlements. Fee is burned; the founding district is built over time. */
cities.post('/', async (c) => {
  requireActive(c);
  requireFlag(c, 'city_founding');
  rateLimit(`cityfound:${c.var.user!.id}`, 3, c.var.now);
  const body = await parseBody(c, FoundCitySchema);
  const db = c.var.db;
  const now = c.var.now;
  const cfg = c.var.cfg;
  const p = await loadPlayer(c);
  if (p.profile.level < cfg.cityMinLevel) fail(ErrorCode.LEVEL_TOO_LOW, `Requires level ${cfg.cityMinLevel}`);
  if (isNovaChunk(body.cx, body.cy)) fail(ErrorCode.INVALID_STATE, 'Territory is taken');
  if (Math.abs(body.cx) > 4096 || Math.abs(body.cy) > 4096) fail(ErrorCode.VALIDATION, 'Too far away');
  const d = CITY_MIN_DISTANCE;
  const [near, mine] = await db.batch([
    db.prepare("SELECT COUNT(*) AS n FROM world_chunks WHERE status <> 'wild' AND cx BETWEEN ? AND ? AND cy BETWEEN ? AND ?").bind(body.cx - d, body.cx + d, body.cy - d, body.cy + d),
    db.prepare("SELECT COUNT(*) AS n FROM cities WHERE (founder_user_id = ? OR mayor_user_id = ?) AND status = 'active'").bind(p.user.id, p.user.id),
  ]);
  if ((near!.results[0] as { n: number }).n > 0) fail(ErrorCode.INVALID_STATE, `A new city needs ${d} chunks of free land around it`);
  if ((mine!.results[0] as { n: number }).n > 0) fail(ErrorCode.LIMIT_REACHED, 'You already lead a city');
  const key = idempotencyKey(c, 'city_found');
  const cityId = '(SELECT id FROM cities WHERE founder_user_id = ? ORDER BY id DESC LIMIT 1)';
  const projectId = "(SELECT id FROM construction_projects WHERE kind = 'expansion' AND target_cx = ? AND target_cy = ? AND status = 'building')";
  const biome = chunkBiome(WORLD_SEED, body.cx, body.cy);
  const tx = new Tx(db, now);
  tx.transfer({ from: userWallet(p.user.id), to: SINK, amount: cfg.cityFoundFee, type: 'city_found_fee', key, initiator: p.user.id, memo: body.name });
  tx.sql(
    'INSERT INTO cities (name, name_lower, is_system, founder_user_id, mayor_user_id, coat, description, tax_bp, population, center_cx, center_cy, created_at) VALUES (?, ?, 0, ?, ?, ?, ?, 300, 1, ?, ?, ?)',
    body.name, body.name.toLowerCase(), p.user.id, p.user.id, JSON.stringify(body.coat), body.description, body.cx, body.cy, now,
  );
  tx.sql(`INSERT INTO wallets (owner_type, owner_id, kind, balance, created_at) VALUES ('city', ${cityId}, 'main', 0, ?)`, p.user.id, now);
  tx.sql('UPDATE cities SET population = MAX(0, population - 1) WHERE id = (SELECT city_id FROM city_members WHERE user_id = ?)', p.user.id);
  tx.sql(
    `INSERT INTO city_members (user_id, city_id, role, joined_at) VALUES (?, ${cityId}, 'mayor', ?) ON CONFLICT (user_id) DO UPDATE SET city_id = excluded.city_id, role = 'mayor', joined_at = excluded.joined_at`,
    p.user.id, p.user.id, now,
  );
  tx.sql(`UPDATE player_profiles SET city_id = ${cityId}, updated_at = ? WHERE user_id = ?`, p.user.id, now, p.user.id);
  tx.sql(
    `INSERT INTO construction_projects (kind, status, title, owner_type, owner_id, created_by, target_cx, target_cy, city_id, build_seconds, build_started_at, complete_at, created_at, updated_at)
     VALUES ('expansion', 'building', ?, 'city', ${cityId}, ?, ?, ?, ${cityId}, ?, ?, ?, ?, ?)`,
    `founding:${body.cx}:${body.cy}`, p.user.id, p.user.id, body.cx, body.cy, p.user.id, cfg.expansionBuildSeconds, now, now + cfg.expansionBuildSeconds * 1000, now, now,
  );
  tx.sql(
    `INSERT INTO world_chunks (cx, cy, status, city_id, biome, version, project_id) VALUES (?, ?, 'developing', ${cityId}, ?, 0, ${projectId})
     ON CONFLICT (cx, cy) DO UPDATE SET status = 'developing', city_id = excluded.city_id, biome = excluded.biome, project_id = excluded.project_id WHERE world_chunks.status = 'wild'`,
    body.cx, body.cy, p.user.id, biome, body.cx, body.cy,
  ).assertChanged();
  tx.sql(`INSERT INTO city_history (city_id, kind, data, created_at) VALUES (${cityId}, 'founded', ?, ?)`, p.user.id, JSON.stringify({ founder: p.profile.name, cx: body.cx, cy: body.cy }), now);
  tx.sql("INSERT INTO world_events (kind, title, starts_at, ends_at, data, created_at) VALUES ('city_founded', ?, ?, ?, ?, ?)", body.name, now, now + 24 * 3600_000, JSON.stringify({ cx: body.cx, cy: body.cy }), now);
  tx.sql("INSERT OR IGNORE INTO player_achievements (user_id, achievement_id, unlocked_at) VALUES (?, 'city_founder', ?)", p.user.id, now);
  tx.worldChange(body.cx, body.cy, 'city_founded');
  await tx.commit({ onCheck: ErrorCode.INSUFFICIENT_FUNDS, onUnique: ErrorCode.NAME_TAKEN, onAssert: ErrorCode.CONFLICT, message: `Not enough PC (fee ${cfg.cityFoundFee}), the name is taken, or the land was just claimed` });
  const city = await db.prepare('SELECT id FROM cities WHERE founder_user_id = ? ORDER BY id DESC LIMIT 1').bind(p.user.id).first<{ id: number }>();
  return c.json({ cityId: city!.id, readyAt: now + cfg.expansionBuildSeconds * 1000 }, 201);
});

cities.post('/:id/join', async (c) => {
  requireActive(c);
  const id = intParam(c, 'id');
  const u = requireUser(c);
  const db = c.var.db;
  const cur = await db.prepare('SELECT city_id, role, joined_at FROM city_members WHERE user_id = ?').bind(u.id).first<{ city_id: number; role: string; joined_at: number }>();
  if (cur?.city_id === id) return c.json({ ok: true });
  if (cur?.role === 'mayor') fail(ErrorCode.INVALID_STATE, 'A mayor cannot leave their city');
  if (cur && c.var.now - cur.joined_at < 24 * 3600_000) fail(ErrorCode.LIMIT_REACHED, 'You can change citizenship once a day');
  const now = c.var.now;
  const tx = new Tx(db, now);
  tx.assert("EXISTS (SELECT 1 FROM cities WHERE id = ? AND status = 'active')", id);
  tx.sql('UPDATE cities SET population = MAX(0, population - 1) WHERE id = (SELECT city_id FROM city_members WHERE user_id = ?)', u.id);
  tx.sql("INSERT INTO city_members (user_id, city_id, role, joined_at) VALUES (?, ?, 'citizen', ?) ON CONFLICT (user_id) DO UPDATE SET city_id = excluded.city_id, role = 'citizen', joined_at = excluded.joined_at", u.id, id, now);
  tx.sql('UPDATE cities SET population = population + 1 WHERE id = ?', id);
  tx.sql('UPDATE player_profiles SET city_id = ?, updated_at = ? WHERE user_id = ?', id, now, u.id);
  await tx.commit({ onAssert: ErrorCode.NOT_FOUND, message: 'city not found' });
  return c.json({ ok: true });
});

async function requireMayor(c: Parameters<typeof intParam>[0]) {
  const id = intParam(c, 'id');
  const u = requireUser(c);
  const city = assertFound(await c.var.db.prepare("SELECT id, name, mayor_user_id, is_system FROM cities WHERE id = ? AND status = 'active'").bind(id).first<{ id: number; name: string; mayor_user_id: number | null; is_system: number }>(), 'city');
  if (city.mayor_user_id !== u.id) fail(ErrorCode.NO_PERMISSION, 'Only the mayor can do this');
  return { city, u, guard: { sql: 'EXISTS (SELECT 1 FROM cities WHERE id = ? AND mayor_user_id = ?)', params: [id, u.id] as unknown[] } };
}

cities.put('/:id/tax', async (c) => {
  requireActive(c);
  const { taxBp } = await parseBody(c, CityTaxSchema);
  if (taxBp > c.var.cfg.cityMaxTaxBp) fail(ErrorCode.VALIDATION, `Tax cannot exceed ${c.var.cfg.cityMaxTaxBp / 100}%`);
  const { city, u, guard } = await requireMayor(c);
  const tx = new Tx(c.var.db, c.var.now);
  tx.assert(guard.sql, ...guard.params);
  tx.sql('UPDATE cities SET tax_bp = ? WHERE id = ?', taxBp, city.id);
  tx.sql('INSERT INTO city_history (city_id, kind, data, created_at) VALUES (?, ?, ?, ?)', city.id, 'tax_changed', JSON.stringify({ taxBp, by: u.id }), c.var.now);
  await tx.commit();
  return c.json({ ok: true });
});

cities.put('/:id', async (c) => {
  requireActive(c);
  const body = await parseBody(c, z.object({ description: z.string().trim().max(280).optional(), coat: CoatSchema.optional() }));
  const { city, guard } = await requireMayor(c);
  const tx = new Tx(c.var.db, c.var.now);
  tx.assert(guard.sql, ...guard.params);
  tx.sql('UPDATE cities SET description = COALESCE(?, description), coat = COALESCE(?, coat) WHERE id = ?', body.description ?? null, body.coat ? JSON.stringify(body.coat) : null, city.id);
  await tx.commit();
  return c.json({ ok: true });
});

/** City treasury spending: grants to citizens (public, logged in city history). */
cities.post('/:id/grant', async (c) => {
  requireActive(c);
  const body = await parseBody(c, z.object({ to: z.string().regex(/^[A-Z0-9]{6,10}$/), amount: z.number().int().min(1).max(1_000_000), reason: z.string().trim().min(3).max(80) }));
  const { city, u, guard } = await requireMayor(c);
  const db = c.var.db;
  const t = assertFound(await db.prepare('SELECT user_id, name FROM player_profiles WHERE public_id = ?').bind(body.to).first<{ user_id: number; name: string }>(), 'player');
  if (t.user_id === u.id) fail(ErrorCode.BAD_REQUEST, 'The mayor cannot pay themselves from the treasury');
  const key = idempotencyKey(c, `citygrant:${city.id}`);
  const tx = new Tx(db, c.var.now);
  tx.assert(guard.sql, ...guard.params);
  tx.assert('EXISTS (SELECT 1 FROM city_members WHERE user_id = ? AND city_id = ?)', t.user_id, city.id);
  tx.transfer({ from: cityWallet(city.id), to: userWallet(t.user_id), amount: body.amount, type: 'city_grant', key, initiator: u.id, ref: ['city', city.id], memo: body.reason });
  tx.sql('INSERT INTO city_history (city_id, kind, data, created_at) VALUES (?, ?, ?, ?)', city.id, 'grant', JSON.stringify({ to: t.name, amount: body.amount, reason: body.reason }), c.var.now);
  tx.notify(t.user_id, 'city_grant', { city: city.name, amount: body.amount, reason: body.reason });
  await tx.commit({ onCheck: ErrorCode.INSUFFICIENT_FUNDS, onAssert: ErrorCode.BAD_REQUEST, onUnique: ErrorCode.CONFLICT, message: 'Not enough funds or the player is not a citizen' });
  return c.json({ ok: true });
});
