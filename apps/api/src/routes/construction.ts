import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { accruedIncome, businessUpgradeCost, expansionRequirements, planBatch } from '@parallel/economy';
import {
  BUSINESS_PRICES,
  BuyPlotSchema,
  CHUNK_SIZE,
  ContributeSchema,
  ErrorCode,
  ExpansionSchema,
  MAX_BUILDING_LEVEL,
  StartConstructionSchema,
  StartProductionSchema,
  WORLD_SEED,
  buildingOriginInLot,
  getBuilding,
  getItem,
  SPEEDUP_MS,
  maxCycles,
  utcDay,
  withTimeCut,
  type ProjectDTO,
} from '@parallel/shared';
import { chunkBiome, isNovaChunk } from '@parallel/world-generator';
import type { Db } from '@parallel/database';
import type { AppEnv } from '../env';
import { idempotencyKey, intParam, loadPlayer, parseBody, perksOf, rateLimit, requireActive, requireFlag, type Player } from '../lib/context';
import { assertFound, fail } from '../lib/errors';
import { awardPoints, cityWallet, counters, grantXp, json, orgWallet, userWallet, walletBalance } from '../lib/game';
import { permGuard, requireOrgPerm } from '../lib/orgs';
import { ESCROW, MINT, SINK, Tx, type Cond, type ItemOwner, type WalletRef } from '../lib/tx';
import { getBuildingRow, type BuildingRow } from '../lib/world';
import { finalizeDueProjects, finalizeProject, type ProjectRow } from '../services/projects';

export const construction = new Hono<AppEnv>();

type Actor = { type: 'user' | 'org' | 'city'; id: number; wallet: WalletRef; items: ItemOwner | null; guard?: Cond };

/** Resolves who acts: the player, their organization (with a permission) or their city (mayor). */
async function resolveActor(db: Db, p: Player, as: 'user' | 'org' | 'city', perm: 'spend_funds' | 'manage_projects' | 'manage_assets'): Promise<Actor> {
  if (as === 'user') return { type: 'user', id: p.user.id, wallet: userWallet(p.user.id), items: { type: 'user', id: p.user.id } };
  if (as === 'org') {
    const m = await requireOrgPerm(db, p.user.id, perm);
    return { type: 'org', id: m.orgId, wallet: orgWallet(m.orgId), items: { type: 'org', id: m.orgId }, guard: permGuard(p.user.id, m.orgId, perm) };
  }
  const city = await db.prepare("SELECT id FROM cities WHERE mayor_user_id = ? AND status = 'active'").bind(p.user.id).first<{ id: number }>();
  if (!city) return fail(ErrorCode.NO_PERMISSION, 'Only a mayor can act for the city');
  return { type: 'city', id: city.id, wallet: cityWallet(city.id), items: null, guard: { sql: 'EXISTS (SELECT 1 FROM cities WHERE id = ? AND mayor_user_id = ?)', params: [city.id, p.user.id] } };
}

/** Can the player operate an owned asset (plot/building)? */
export async function canOperate(db: Db, p: Player, ownerType: string, ownerId: number, perm: 'manage_projects' | 'manage_assets'): Promise<Actor | null> {
  if (ownerType === 'user' && ownerId === p.user.id) return resolveActor(db, p, 'user', perm);
  if (ownerType === 'org' && p.profile.org_id === ownerId) return resolveActor(db, p, 'org', perm).catch(() => null);
  if (ownerType === 'city') {
    const a = await resolveActor(db, p, 'city', perm).catch(() => null);
    return a && a.id === ownerId ? a : null;
  }
  return null;
}

// ---------------- Plots ----------------

construction.get('/plots/:id', async (c) => {
  const id = intParam(c, 'id');
  const plot = assertFound(await c.var.db.prepare('SELECT * FROM land_plots WHERE id = ?').bind(id).first(), 'plot');
  return c.json({ plot });
});

construction.post('/plots/:id/buy', async (c) => {
  requireActive(c);
  const id = intParam(c, 'id');
  const body = await parseBody(c, BuyPlotSchema.extend({ as: z.enum(['user', 'org', 'city']).optional() }));
  const db = c.var.db;
  const now = c.var.now;
  const p = await loadPlayer(c);
  const as = body.as ?? (body.forOrg ? 'org' : 'user');
  const actor = await resolveActor(db, p, as, as === 'org' ? 'manage_assets' : 'spend_funds');
  const plot = assertFound(await db.prepare('SELECT * FROM land_plots WHERE id = ?').bind(id).first<{ id: number; cx: number; cy: number; status: string; price: number; city_id: number | null }>(), 'plot');
  if (plot.status !== 'available') fail(ErrorCode.CONFLICT, 'This plot is already owned');
  if (as === 'user') {
    const owned = await db.prepare("SELECT COUNT(*) AS n FROM land_plots WHERE owner_type = 'user' AND owner_id = ?").bind(p.user.id).first<{ n: number }>();
    const limit = 3 + Math.floor(p.profile.level / 5);
    if ((owned?.n ?? 0) >= limit) fail(ErrorCode.LIMIT_REACHED, `You can own up to ${limit} plots at your level`);
  }
  if ((await walletBalance(db, actor.wallet)) < plot.price) fail(ErrorCode.INSUFFICIENT_FUNDS, 'Not enough PC');
  const key = idempotencyKey(c, `plot:${id}`);
  const toCity = plot.city_id && !(actor.type === 'city' && actor.id === plot.city_id) ? Math.floor(plot.price / 2) : 0;
  const tx = new Tx(db, now);
  if (actor.guard) tx.assert(actor.guard.sql, ...actor.guard.params);
  tx.sql("UPDATE land_plots SET status = 'owned', owner_type = ?, owner_id = ?, acquired_at = ? WHERE id = ? AND status = 'available'", actor.type, actor.id, now, id).assertChanged();
  if (toCity) tx.transfer({ from: actor.wallet, to: cityWallet(plot.city_id!), amount: toCity, type: 'plot_purchase', key: `${key}:city`, group: key, initiator: p.user.id, ref: ['plot', id] });
  tx.transfer({ from: actor.wallet, to: SINK, amount: plot.price - toCity, type: 'plot_purchase', key, group: key, initiator: p.user.id, ref: ['plot', id] });
  tx.worldChange(plot.cx, plot.cy, 'plot_sold', id);
  await tx.commit({ onAssert: ErrorCode.CONFLICT, message: 'This plot was just bought by someone else' });
  return c.json({ ok: true, plotId: id });
});

// ---------------- Construction ----------------

construction.post('/construction', async (c) => {
  requireActive(c);
  const body = await parseBody(c, StartConstructionSchema);
  const db = c.var.db;
  const now = c.var.now;
  const p = await loadPlayer(c);
  const def = getBuilding(body.buildingType);
  if (!def || !def.buildable) return fail(ErrorCode.BAD_REQUEST, 'Unknown building type');
  if (p.profile.level < def.minLevel) fail(ErrorCode.LEVEL_TOO_LOW, `Requires level ${def.minLevel}`);
  const plot = assertFound(await db.prepare('SELECT * FROM land_plots WHERE id = ?').bind(body.plotId).first<{ id: number; x: number; y: number; cx: number; cy: number; owner_type: string; owner_id: number; city_id: number | null; status: string }>(), 'plot');
  if (plot.status !== 'owned') fail(ErrorCode.NOT_OWNER, 'Buy the plot first');
  const actor = await canOperate(db, p, plot.owner_type, plot.owner_id, 'manage_projects');
  if (!actor) return fail(ErrorCode.NOT_OWNER, 'You cannot build on this plot');
  const exists = await db.prepare('SELECT id FROM buildings WHERE plot_id = ?').bind(plot.id).first();
  if (exists) fail(ErrorCode.CONFLICT, 'There is already a building on this plot');
  const o = buildingOriginInLot(def, plot.x, plot.y);
  const tx = new Tx(db, now);
  if (actor.guard) tx.assert(actor.guard.sql, ...actor.guard.params);
  tx.assert("EXISTS (SELECT 1 FROM land_plots WHERE id = ? AND owner_type = ? AND owner_id = ?)", plot.id, plot.owner_type, plot.owner_id);
  const title = body.name?.trim() || def.id;
  tx.sql(
    `INSERT INTO construction_projects (kind, status, title, owner_type, owner_id, created_by, building_type, city_id, build_seconds, created_at, updated_at)
     VALUES (?, 'funding', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    actor.type === 'city' ? 'city_project' : 'building', title, actor.type, actor.id, p.user.id, def.id, plot.city_id,
    // VIP / build boost of the player who starts the project shortens its build time
    Math.max(10, Math.round(withTimeCut(def.buildSeconds * 1000, perksOf(c, p).buildPct) / 1000)), now, now,
  );
  const projectId = '(SELECT id FROM construction_projects WHERE created_by = ? ORDER BY id DESC LIMIT 1)';
  tx.sql(
    `INSERT INTO buildings (type, x, y, w, d, cx, cy, plot_id, owner_type, owner_id, city_id, name, variant, level, status, project_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'construction', ${projectId}, ?, ?)`,
    def.id, o.x, o.y, def.w, def.d, Math.floor(o.x / CHUNK_SIZE), Math.floor(o.y / CHUNK_SIZE), plot.id, actor.type, actor.id, plot.city_id, body.name?.trim() || null, body.variant, p.user.id, now, now,
  );
  tx.sql(`UPDATE construction_projects SET building_id = (SELECT id FROM buildings WHERE plot_id = ?) WHERE id = ${projectId}`, plot.id, p.user.id);
  const reqs: [string, number][] = ([['pc', def.cost.pc], ...Object.entries(def.cost.items)] as [string, number][]).filter(([, v]) => v > 0);
  tx.sql(
    `INSERT INTO project_requirements (project_id, resource, required) VALUES ${reqs.map(() => `(${projectId}, ?, ?)`).join(', ')}`,
    ...reqs.flatMap(([r, v]) => [p.user.id, r, v]),
  );
  tx.worldChange(plot.cx, plot.cy, 'construction_start', plot.id);
  await tx.commit({ onUnique: ErrorCode.CONFLICT, message: 'This plot is already being built on' });
  const proj = await db.prepare('SELECT id FROM construction_projects WHERE created_by = ? ORDER BY id DESC LIMIT 1').bind(p.user.id).first<{ id: number }>();
  return c.json({ projectId: proj!.id }, 201);
});

// ---------------- Projects ----------------

async function projectDTO(db: Db, pr: ProjectRow, viewer: number | null): Promise<ProjectDTO> {
  const [reqs, contribs, owner] = await db.batch([
    db.prepare('SELECT resource, required, contributed FROM project_requirements WHERE project_id = ? ORDER BY resource').bind(pr.id),
    db.prepare('SELECT c.user_id, p.name, p.public_id, SUM(c.value) AS value FROM construction_contributions c LEFT JOIN player_profiles p ON p.user_id = c.user_id WHERE c.project_id = ? GROUP BY c.user_id ORDER BY value DESC LIMIT 20').bind(pr.id),
    db.prepare(`SELECT CASE ? WHEN 'user' THEN (SELECT name FROM player_profiles WHERE user_id = ?) WHEN 'org' THEN (SELECT name FROM organizations WHERE id = ?) WHEN 'city' THEN (SELECT name FROM cities WHERE id = ?) ELSE 'PARALLEL' END AS name`).bind(pr.owner_type, pr.owner_id, pr.owner_id, pr.owner_id),
  ]);
  const cl = contribs!.results as { user_id: number; name: string; public_id: string; value: number }[];
  return {
    id: pr.id,
    kind: pr.kind,
    status: pr.status,
    title: pr.title,
    buildingType: pr.building_type,
    buildingId: pr.building_id,
    target: pr.target_cx !== null && pr.target_cy !== null ? { cx: pr.target_cx, cy: pr.target_cy } : null,
    owner: { type: pr.owner_type, id: pr.owner_id, name: (owner!.results[0] as { name: string | null }).name },
    requirements: reqs!.results as ProjectDTO['requirements'],
    buildSeconds: pr.build_seconds,
    completeAt: pr.complete_at,
    createdAt: pr.created_at,
    contributors: cl.map((r) => ({ name: r.name, publicId: r.public_id, value: r.value })),
    myContribution: cl.find((r) => r.user_id === viewer)?.value ?? 0,
  };
}

construction.get('/projects', async (c) => {
  const db = c.var.db;
  await finalizeDueProjects(db, c.var.now, 3, c.var.cfg);
  const kind = c.req.query('kind');
  const mine = c.req.query('mine') === '1';
  const uid = c.var.user?.id ?? 0;
  const rows = await db
    .prepare(
      `SELECT * FROM construction_projects WHERE status IN ('funding', 'building')
       ${kind ? 'AND kind = ?' : ''} ${mine ? 'AND (created_by = ? OR id IN (SELECT project_id FROM construction_contributions WHERE user_id = ?))' : ''}
       ORDER BY CASE kind WHEN 'expansion' THEN 0 WHEN 'city_project' THEN 1 ELSE 2 END, id DESC LIMIT 50`,
    )
    .bind(...(kind ? [kind] : []), ...(mine ? [uid, uid] : []))
    .all<ProjectRow>();
  const items = [];
  for (const r of rows.results.slice(0, 20)) items.push(await projectDTO(db, r, uid));
  return c.json({ items });
});

construction.get('/projects/:id', async (c) => {
  const id = intParam(c, 'id');
  const db = c.var.db;
  let pr = assertFound(await db.prepare('SELECT * FROM construction_projects WHERE id = ?').bind(id).first<ProjectRow>(), 'project');
  if (pr.status === 'building' && pr.complete_at !== null && pr.complete_at <= c.var.now) {
    await finalizeProject(db, c.var.now, pr, c.var.cfg).catch(() => undefined);
    pr = (await db.prepare('SELECT * FROM construction_projects WHERE id = ?').bind(id).first<ProjectRow>())!;
  }
  return c.json({ project: await projectDTO(db, pr, c.var.user?.id ?? null) });
});

construction.post('/projects/:id/contribute', async (c) => {
  requireActive(c);
  rateLimit(`contrib:${c.var.user!.id}`, 30, c.var.now);
  const id = intParam(c, 'id');
  const body = await parseBody(c, ContributeSchema);
  const db = c.var.db;
  const now = c.var.now;
  const cfg = c.var.cfg;
  const p = await loadPlayer(c);
  const pr = assertFound(await db.prepare('SELECT * FROM construction_projects WHERE id = ?').bind(id).first<ProjectRow>(), 'project');
  if (pr.status !== 'funding') fail(ErrorCode.INVALID_STATE, 'This project is not accepting contributions');
  const actor = await resolveActor(db, p, body.fromOrg ? 'org' : 'user', 'spend_funds');
  const reqs = (await db.prepare('SELECT resource, required, contributed FROM project_requirements WHERE project_id = ?').bind(id).all<{ resource: string; required: number; contributed: number }>()).results;
  const remaining = new Map(reqs.map((r) => [r.resource, r.required - r.contributed]));
  const key = idempotencyKey(c, `contrib:${id}`);
  const tx = new Tx(db, now);
  if (actor.guard) tx.assert(actor.guard.sql, ...actor.guard.params);
  let value = 0;
  const pc = Math.min(body.pc, remaining.get('pc') ?? 0);
  if (pc > 0) {
    if ((await walletBalance(db, actor.wallet)) < pc) fail(ErrorCode.INSUFFICIENT_FUNDS, 'Not enough PC');
    tx.transfer({ from: actor.wallet, to: ESCROW, amount: pc, type: 'project_contribution', key: `${key}:pc`, group: key, initiator: p.user.id, ref: ['project', id] });
    tx.sql("UPDATE project_requirements SET contributed = contributed + ? WHERE project_id = ? AND resource = 'pc'", pc, id);
    tx.sql("INSERT INTO construction_contributions (project_id, user_id, org_id, resource, qty, value, idempotency_key, created_at) VALUES (?, ?, ?, 'pc', ?, ?, ?, ?)", id, p.user.id, actor.type === 'org' ? actor.id : null, pc, pc, `${key}:pc`, now);
    value += pc;
  }
  for (const it of body.items) {
    const q = Math.min(it.qty, remaining.get(it.itemId) ?? 0);
    if (q <= 0) continue;
    const def = getItem(it.itemId)!;
    tx.removeItem(actor.items!, it.itemId, q);
    tx.sql('UPDATE project_requirements SET contributed = contributed + ? WHERE project_id = ? AND resource = ?', q, id, it.itemId);
    tx.sql('INSERT INTO construction_contributions (project_id, user_id, org_id, resource, qty, value, idempotency_key, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', id, p.user.id, actor.type === 'org' ? actor.id : null, it.itemId, q, q * def.value, `${key}:${it.itemId}`, now);
    value += q * def.value;
  }
  if (value === 0) fail(ErrorCode.BAD_REQUEST, 'Nothing to contribute (requirement already met or empty contribution)');
  // Funding complete → start the build timer.
  tx.sql(
    `UPDATE construction_projects SET status = 'building', build_started_at = ?, complete_at = ? + build_seconds * 1000, updated_at = ?
     WHERE id = ? AND status = 'funding' AND NOT EXISTS (SELECT 1 FROM project_requirements WHERE project_id = ? AND contributed < required)`,
    now, now, now, id, id,
  );
  if (pr.building_id) tx.sql('UPDATE buildings SET build_complete_at = (SELECT complete_at FROM construction_projects WHERE id = ?) WHERE id = ?', id, pr.building_id);
  const action = pr.kind === 'expansion' ? 'expansion' : 'contribution';
  const cnt = await counters(db, p.user.id, utcDay(now), [`pts_${action}`]);
  awardPoints(tx, cfg, p, action, cnt[`pts_${action}`] ?? 0, {}, Math.min(5, 1 + Math.floor(value / 2000)));
  grantXp(tx, p, Math.min(80, 5 + Math.floor(value / 100)), pr.kind === 'expansion' ? 'urban_development' : 'construction');
  if (pr.target_cx !== null && pr.target_cy !== null) tx.worldChange(pr.target_cx, pr.target_cy, 'project_progress', id);
  else if (pr.building_id) {
    const b = await getBuildingRow(db, pr.building_id);
    if (b) tx.worldChange(b.cx, b.cy, 'project_progress', id);
  }
  if (pr.created_by !== p.user.id) tx.notify(pr.created_by, 'project_contribution', { projectId: id, title: pr.title, by: p.profile.name, value });
  await tx.commit({ onCheck: ErrorCode.CONFLICT, onAssert: ErrorCode.INSUFFICIENT_ITEMS, message: 'Contribution could not be applied (not enough resources or requirement already met)' });
  const updated = (await db.prepare('SELECT * FROM construction_projects WHERE id = ?').bind(id).first<ProjectRow>())!;
  return c.json({ project: await projectDTO(db, updated, p.user.id), contributed: value });
});

/** Premium speed-up token: anyone may spend one on a project that is being built (helping a friend counts). */
construction.post('/projects/:id/speedup', async (c) => {
  requireActive(c);
  const id = intParam(c, 'id');
  const db = c.var.db;
  const now = c.var.now;
  const p = await loadPlayer(c);
  const pr = assertFound(await db.prepare('SELECT * FROM construction_projects WHERE id = ?').bind(id).first<ProjectRow>(), 'project');
  if (pr.status !== 'building' || pr.complete_at === null || pr.complete_at <= now) return fail(ErrorCode.INVALID_STATE, 'Only a project under construction can be sped up');
  const next = Math.max(now, pr.complete_at - SPEEDUP_MS);
  const tx = new Tx(db, now);
  tx.removeItem({ type: 'user', id: p.user.id }, 'token_speedup', 1);
  tx.sql("UPDATE construction_projects SET complete_at = ?, updated_at = ? WHERE id = ? AND status = 'building' AND complete_at = ?", next, now, id, pr.complete_at).assertChanged();
  if (pr.building_id) tx.sql('UPDATE buildings SET build_complete_at = ? WHERE id = ?', next, pr.building_id);
  tx.audit(p.user.id, 'project.speedup', 'project', id, { from: pr.complete_at, to: next });
  await tx.commit({ onAssert: ErrorCode.INSUFFICIENT_ITEMS, message: 'No speed-up tokens (or the timer changed)' });
  if (next <= now) await finalizeDueProjects(db, now, 3);
  return c.json({ completeAt: next });
});

construction.post('/projects/:id/cancel', async (c) => {
  requireActive(c);
  const id = intParam(c, 'id');
  const db = c.var.db;
  const now = c.var.now;
  const p = await loadPlayer(c);
  const pr = assertFound(await db.prepare('SELECT * FROM construction_projects WHERE id = ?').bind(id).first<ProjectRow>(), 'project');
  if (pr.kind === 'expansion') fail(ErrorCode.INVALID_STATE, 'Expansion projects cannot be cancelled');
  if (pr.status !== 'funding') fail(ErrorCode.INVALID_STATE, 'Only projects in funding can be cancelled');
  if (pr.created_by !== p.user.id) fail(ErrorCode.NOT_OWNER);
  const contribs = (await db.prepare('SELECT user_id, org_id, resource, SUM(qty) AS qty FROM construction_contributions WHERE project_id = ? GROUP BY user_id, org_id, resource').bind(id).all<{ user_id: number; org_id: number | null; resource: string; qty: number }>()).results;
  if (contribs.length > 8) fail(ErrorCode.INVALID_STATE, 'Too many contributors to cancel automatically; contact support');
  const tx = new Tx(db, now);
  tx.sql("UPDATE construction_projects SET status = 'cancelled', updated_at = ? WHERE id = ? AND status = 'funding'", now, id).assertChanged();
  for (const r of contribs) {
    const to: WalletRef = r.org_id ? orgWallet(r.org_id) : userWallet(r.user_id);
    const owner: ItemOwner = r.org_id ? { type: 'org', id: r.org_id } : { type: 'user', id: r.user_id };
    if (r.resource === 'pc') tx.transfer({ from: ESCROW, to, amount: r.qty, type: 'project_refund', key: `refund:${id}:${r.user_id}:${r.org_id ?? 0}`, ref: ['project', id] });
    else tx.addItem(owner, r.resource, r.qty, 'earned');
  }
  if (pr.building_id) {
    const b = await getBuildingRow(db, pr.building_id);
    tx.sql("DELETE FROM buildings WHERE id = ? AND status = 'construction'", pr.building_id);
    if (b) tx.worldChange(b.cx, b.cy, 'construction_cancel', pr.building_id);
  }
  await tx.commit();
  return c.json({ ok: true });
});

// ---------------- Territory expansion ----------------

construction.post('/expansion', async (c) => {
  requireActive(c);
  requireFlag(c, 'expansion');
  const { cx, cy } = await parseBody(c, ExpansionSchema);
  const db = c.var.db;
  const now = c.var.now;
  const cfg = c.var.cfg;
  const p = await loadPlayer(c);
  if (p.profile.level < 3) fail(ErrorCode.LEVEL_TOO_LOW, 'Requires level 3');
  if (isNovaChunk(cx, cy)) fail(ErrorCode.INVALID_STATE, 'Already developed');
  const [self, neigh, count] = await db.batch([
    db.prepare('SELECT status FROM world_chunks WHERE cx = ? AND cy = ?').bind(cx, cy),
    db.prepare("SELECT cx, cy, city_id FROM world_chunks WHERE status = 'developed' AND ((cx = ? AND cy IN (?, ?)) OR (cy = ? AND cx IN (?, ?)))").bind(cx, cy - 1, cy + 1, cy, cx - 1, cx + 1),
    db.prepare("SELECT COUNT(*) AS n FROM world_chunks WHERE status = 'developed'"),
  ]);
  const st = (self!.results[0] as { status?: string } | undefined)?.status ?? 'wild';
  if (st !== 'wild') fail(ErrorCode.CONFLICT, 'This territory is already being developed');
  const nb = neigh!.results as { cx: number; cy: number; city_id: number | null }[];
  if (!nb.length) fail(ErrorCode.UNREACHABLE, 'Territory must border developed land (roads connect from a neighbouring district)');
  const cityId = nb.find((n) => n.city_id === p.profile.city_id)?.city_id ?? nb.find((n) => n.city_id !== null)?.city_id ?? null;
  const req = expansionRequirements(cfg, cx, cy, (count!.results[0] as { n: number }).n);
  const biome = chunkBiome(WORLD_SEED, cx, cy);
  const tx = new Tx(db, now);
  tx.sql(
    `INSERT INTO construction_projects (kind, status, title, owner_type, owner_id, created_by, target_cx, target_cy, city_id, build_seconds, created_at, updated_at)
     VALUES ('expansion', 'funding', ?, 'system', 0, ?, ?, ?, ?, ?, ?, ?)`,
    `district:${cx}:${cy}`, p.user.id, cx, cy, cityId, cfg.expansionBuildSeconds, now, now,
  );
  const projectId = "(SELECT id FROM construction_projects WHERE kind = 'expansion' AND target_cx = ? AND target_cy = ? AND status = 'funding')";
  const reqs: [string, number][] = [['pc', req.pc], ...Object.entries(req.items)];
  tx.sql(`INSERT INTO project_requirements (project_id, resource, required) VALUES ${reqs.map(() => `(${projectId}, ?, ?)`).join(', ')}`, ...reqs.flatMap(([r, v]) => [cx, cy, r, v]));
  tx.sql(`INSERT INTO world_chunks (cx, cy, status, city_id, biome, version, project_id) VALUES (?, ?, 'developing', ?, ?, 0, ${projectId})
     ON CONFLICT (cx, cy) DO UPDATE SET status = 'developing', city_id = excluded.city_id, biome = excluded.biome, project_id = excluded.project_id`, cx, cy, cityId, biome, cx, cy);
  tx.worldChange(cx, cy, 'expansion_start');
  await tx.commit({ onUnique: ErrorCode.CONFLICT, message: 'An expansion project already exists here' });
  const proj = await db.prepare(projectId.slice(1, -1)).bind(cx, cy).first<{ id: number }>();
  return c.json({ projectId: proj?.id ?? null, requirements: req, biome }, 201);
});

construction.get('/expansion/quote', async (c) => {
  const cx = Number(c.req.query('cx'));
  const cy = Number(c.req.query('cy'));
  if (!Number.isInteger(cx) || !Number.isInteger(cy)) fail(ErrorCode.BAD_REQUEST);
  const n = await c.var.db.prepare("SELECT COUNT(*) AS n FROM world_chunks WHERE status = 'developed'").first<{ n: number }>();
  return c.json({ requirements: expansionRequirements(c.var.cfg, cx, cy, n?.n ?? 4), biome: chunkBiome(WORLD_SEED, cx, cy) });
});

// ---------------- Building management: income, upgrades, production ----------------

async function operableBuilding(c: Context<AppEnv>, id: number, perm: 'manage_assets' | 'manage_projects') {
  const p = await loadPlayer(c);
  const b = assertFound(await getBuildingRow(c.var.db, id), 'building');
  const actor = await canOperate(c.var.db, p, b.owner_type, b.owner_id, perm);
  if (!actor) return fail(ErrorCode.NOT_OWNER, 'You do not manage this building');
  if (b.status !== 'active') fail(ErrorCode.INVALID_STATE, 'Building is not active');
  return { p, b, actor };
}

construction.post('/buildings/:id/collect', async (c) => {
  requireActive(c);
  const id = intParam(c, 'id');
  const { p, b, actor } = await operableBuilding(c, id, 'manage_assets');
  const def = getBuilding(b.type);
  if (!def?.income) return fail(ErrorCode.INVALID_STATE, 'This building has no income');
  const now = c.var.now;
  const since = b.income_collected_at ?? b.created_at;
  const amount = accruedIncome(def.income.pcPerHour * b.level, def.income.capHours, since, now);
  if (amount < 1) fail(ErrorCode.INVALID_STATE, 'Nothing to collect yet');
  let tax = 0;
  let cityId: number | null = null;
  if (b.city_id) {
    const city = await c.var.db.prepare('SELECT id, tax_bp FROM cities WHERE id = ?').bind(b.city_id).first<{ id: number; tax_bp: number }>();
    if (city && !(actor.type === 'city' && actor.id === city.id)) {
      tax = Math.floor((amount * city.tax_bp) / 10_000);
      cityId = city.id;
    }
  }
  const tx = new Tx(c.var.db, now);
  tx.sql('UPDATE buildings SET income_collected_at = ?, updated_at = ? WHERE id = ? AND COALESCE(income_collected_at, created_at) = ?', now, now, id, since).assertChanged();
  tx.transfer({ from: MINT, to: actor.wallet, amount: amount - tax, type: 'building_income', key: `income:${id}:${since}`, initiator: p.user.id, ref: ['building', id] });
  if (tax > 0 && cityId) tx.transfer({ from: MINT, to: cityWallet(cityId), amount: tax, type: 'city_tax', key: `income_tax:${id}:${since}`, ref: ['building', id] });
  await tx.commit({ onUnique: ErrorCode.CONFLICT });
  return c.json({ collected: amount - tax, tax });
});

/** Player-built types cost half their build cost per level; bought city businesses a share of their price. */
function upgradeCost(b: BuildingRow): { pc: number; items: Record<string, number> } | null {
  const def = getBuilding(b.type);
  if (!def) return null;
  if (def.buildable) return { pc: Math.ceil((def.cost.pc * b.level) / 2), items: Object.fromEntries(Object.entries(def.cost.items).map(([k, v]) => [k, Math.ceil((v * b.level) / 2)])) };
  const price = BUSINESS_PRICES[b.type];
  return price && b.owner_type !== 'system' ? businessUpgradeCost(price, b.level) : null;
}

construction.post('/buildings/:id/upgrade', async (c) => {
  requireActive(c);
  const id = intParam(c, 'id');
  const { p, b, actor } = await operableBuilding(c, id, 'manage_projects');
  const cost = upgradeCost(b);
  if (!cost) return fail(ErrorCode.INVALID_STATE, 'System buildings cannot be upgraded');
  if (b.level >= MAX_BUILDING_LEVEL) fail(ErrorCode.LIMIT_REACHED, 'Maximum level');
  const running = await c.var.db.prepare("SELECT 1 AS x FROM production_batches WHERE building_id = ? AND status = 'running'").bind(id).first();
  if (running) fail(ErrorCode.BUSY, 'Wait for production to finish');
  const { pc, items } = cost;
  const tx = new Tx(c.var.db, c.var.now);
  if (actor.guard) tx.assert(actor.guard.sql, ...actor.guard.params);
  tx.sql('UPDATE buildings SET level = level + 1, updated_at = ? WHERE id = ? AND level = ?', c.var.now, id, b.level).assertChanged();
  tx.transfer({ from: actor.wallet, to: SINK, amount: pc, type: 'building_upgrade', key: idempotencyKey(c, `upgrade:${id}:${b.level}`), initiator: p.user.id, ref: ['building', id] });
  if (actor.items) for (const [k, v] of Object.entries(items)) tx.removeItem(actor.items, k, v);
  tx.worldChange(b.cx, b.cy, 'building_upgrade', id);
  grantXp(tx, p, 30 * b.level, 'construction');
  await tx.commit({ onAssert: ErrorCode.INSUFFICIENT_ITEMS, message: 'Not enough materials for the upgrade' });
  return c.json({ level: b.level + 1, cost: { pc, items } });
});

construction.get('/buildings/:id/upgrade-cost', async (c) => {
  const b = assertFound(await getBuildingRow(c.var.db, intParam(c, 'id')), 'building');
  const cost = upgradeCost(b);
  if (!cost) return fail(ErrorCode.INVALID_STATE, 'System buildings cannot be upgraded');
  return c.json({ level: b.level, max: MAX_BUILDING_LEVEL, ...cost });
});

construction.put('/buildings/:id/name', async (c) => {
  requireActive(c);
  const id = intParam(c, 'id');
  const { name } = await parseBody(c, z.object({ name: z.string().trim().min(1).max(32) }));
  const { b } = await operableBuilding(c, id, 'manage_projects');
  const tx = new Tx(c.var.db, c.var.now);
  tx.sql('UPDATE buildings SET name = ?, updated_at = ? WHERE id = ?', name, c.var.now, id);
  tx.worldChange(b.cx, b.cy, 'building_rename', id);
  await tx.commit();
  return c.json({ name });
});

/** Transfer ownership of a building and its plot to another player (gift). */
construction.post('/buildings/:id/transfer', async (c) => {
  requireActive(c);
  const id = intParam(c, 'id');
  const { toPlayer } = await parseBody(c, z.object({ toPlayer: z.string().regex(/^[A-Z0-9]{6,10}$/) }));
  const db = c.var.db;
  const p = await loadPlayer(c);
  const b = assertFound(await getBuildingRow(db, id), 'building');
  if (b.owner_type !== 'user' || b.owner_id !== p.user.id) fail(ErrorCode.NOT_OWNER);
  const to = assertFound(await db.prepare('SELECT user_id FROM player_profiles WHERE public_id = ?').bind(toPlayer).first<{ user_id: number }>(), 'player');
  if (to.user_id === p.user.id) fail(ErrorCode.BAD_REQUEST, 'Cannot transfer to yourself');
  const running = await db.prepare("SELECT 1 AS x FROM production_batches WHERE building_id = ? AND status = 'running'").bind(id).first();
  if (running) fail(ErrorCode.BUSY, 'Wait for production to finish');
  const tx = new Tx(db, c.var.now);
  tx.sql("UPDATE buildings SET owner_id = ?, updated_at = ? WHERE id = ? AND owner_type = 'user' AND owner_id = ?", to.user_id, c.var.now, id, p.user.id).assertChanged();
  if (b.plot_id) tx.sql("UPDATE land_plots SET owner_id = ? WHERE id = ? AND owner_type = 'user' AND owner_id = ?", to.user_id, b.plot_id, p.user.id).assertChanged();
  tx.worldChange(b.cx, b.cy, 'building_transfer', id);
  tx.notify(to.user_id, 'property_received', { buildingId: id, from: p.profile.name, type: b.type });
  tx.audit(p.user.id, 'building.transfer', 'building', id, { to: to.user_id });
  await tx.commit();
  return c.json({ ok: true });
});

construction.post('/buildings/:id/production', async (c) => {
  requireActive(c);
  const id = intParam(c, 'id');
  const body = await parseBody(c, StartProductionSchema);
  const { p, b, actor } = await operableBuilding(c, id, 'manage_assets');
  const def = getBuilding(b.type)!;
  if (!def.recipes?.includes(body.recipeId)) return fail(ErrorCode.BAD_REQUEST, 'This building cannot run that recipe');
  if (!actor.items) return fail(ErrorCode.INVALID_STATE, 'City buildings cannot run production');
  if (body.cycles > maxCycles(b.level)) fail(ErrorCode.LIMIT_REACHED, `Max ${maxCycles(b.level)} cycles at level ${b.level}`);
  const biome = isNovaChunk(b.cx, b.cy) ? 'plains' : chunkBiome(WORLD_SEED, b.cx, b.cy);
  const plan0 = planBatch(body.recipeId, body.cycles, false)!;
  const plan = planBatch(body.recipeId, body.cycles, plan0.recipe.bonusBiomes?.includes(biome) ?? false)!;
  if ((await walletBalance(c.var.db, actor.wallet)) < plan.fee) fail(ErrorCode.INSUFFICIENT_FUNDS, 'Not enough PC for the utility fee');
  const now = c.var.now;
  const tx = new Tx(c.var.db, now);
  if (actor.guard) tx.assert(actor.guard.sql, ...actor.guard.params);
  for (const [k, v] of Object.entries(plan.inputs)) tx.removeItem(actor.items, k, v);
  tx.transfer({ from: actor.wallet, to: SINK, amount: plan.fee, type: 'production_fee', key: idempotencyKey(c, `prod:${id}`), initiator: p.user.id, ref: ['building', id] });
  tx.sql(
    `INSERT INTO production_batches (building_id, recipe_id, cycles, outputs, owner_type, owner_id, started_by, started_at, complete_at, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'running')`,
    id, body.recipeId, body.cycles, JSON.stringify(plan.outputs), actor.type, actor.id, p.user.id, now, now + withTimeCut(plan.durationMs, perksOf(c, p).buildPct),
  );
  await tx.commit({ onAssert: ErrorCode.INSUFFICIENT_ITEMS, onUnique: ErrorCode.BUSY, message: 'Missing inputs or production already running' });
  return c.json({ completeAt: now + withTimeCut(plan.durationMs, perksOf(c, p).buildPct), outputs: plan.outputs, fee: plan.fee }, 201);
});

/** Premium speed-up token: removes one hour from a running production batch (manager of the building only). */
construction.post('/buildings/:id/production/speedup', async (c) => {
  requireActive(c);
  const id = intParam(c, 'id');
  const { p } = await operableBuilding(c, id, 'manage_assets');
  const now = c.var.now;
  const batch = await c.var.db.prepare("SELECT id, complete_at FROM production_batches WHERE building_id = ? AND status = 'running'").bind(id).first<{ id: number; complete_at: number }>();
  if (!batch || batch.complete_at <= now) return fail(ErrorCode.INVALID_STATE, 'Nothing to speed up');
  const tx = new Tx(c.var.db, now);
  tx.removeItem({ type: 'user', id: p.user.id }, 'token_speedup', 1);
  tx.sql("UPDATE production_batches SET complete_at = MAX(?, complete_at - ?) WHERE id = ? AND status = 'running' AND complete_at = ?", now, SPEEDUP_MS, batch.id, batch.complete_at).assertChanged();
  await tx.commit({ onAssert: ErrorCode.INSUFFICIENT_ITEMS, message: 'No speed-up tokens (or the timer changed)' });
  return c.json({ completeAt: Math.max(now, batch.complete_at - SPEEDUP_MS) });
});

construction.post('/buildings/:id/production/collect', async (c) => {
  requireActive(c);
  const id = intParam(c, 'id');
  const { p, actor } = await operableBuilding(c, id, 'manage_assets');
  const db = c.var.db;
  const now = c.var.now;
  const batch = await db.prepare("SELECT * FROM production_batches WHERE building_id = ? AND status = 'running'").bind(id).first<{ id: number; complete_at: number; outputs: string; cycles: number; owner_type: 'user' | 'org'; owner_id: number }>();
  if (!batch) return fail(ErrorCode.INVALID_STATE, 'Nothing is being produced');
  if (batch.complete_at > now) fail(ErrorCode.INVALID_STATE, 'Production is not finished yet');
  const outputs = json<Record<string, number>>(batch.outputs, {});
  const tx = new Tx(db, now);
  tx.sql("UPDATE production_batches SET status = 'collected', collected_at = ? WHERE id = ? AND status = 'running'", now, batch.id).assertChanged();
  for (const [k, v] of Object.entries(outputs)) tx.addItem({ type: batch.owner_type, id: batch.owner_id }, k, v, 'earned');
  const cnt = await counters(db, p.user.id, utcDay(now), ['pts_production']);
  awardPoints(tx, c.var.cfg, p, 'production', cnt.pts_production ?? 0, {}, Math.min(3, 1 + Math.floor(batch.cycles / 20)));
  grantXp(tx, p, Math.min(60, 4 + batch.cycles), 'production');
  void actor;
  await tx.commit();
  return c.json({ outputs });
});

export async function buildingsOf(db: Db, ownerType: string, ownerId: number): Promise<BuildingRow[]> {
  return (await db.prepare('SELECT * FROM buildings WHERE owner_type = ? AND owner_id = ? ORDER BY id').bind(ownerType, ownerId).all<BuildingRow>()).results;
}

construction.get('/properties', async (c) => {
  const p = await loadPlayer(c);
  const db = c.var.db;
  const [plots, buildings] = await db.batch([
    db.prepare("SELECT * FROM land_plots WHERE owner_type = 'user' AND owner_id = ? ORDER BY id").bind(p.user.id),
    db.prepare("SELECT b.*, (SELECT complete_at FROM production_batches WHERE building_id = b.id AND status = 'running') AS batch_complete_at FROM buildings b WHERE b.owner_type = 'user' AND b.owner_id = ? ORDER BY b.id").bind(p.user.id),
  ]);
  const now = c.var.now;
  return c.json({
    plots: plots!.results,
    buildings: (buildings!.results as unknown as (BuildingRow & { batch_complete_at: number | null })[]).map((b) => {
      const def = getBuilding(b.type);
      return { ...b, incomeReady: def?.income && b.status === 'active' ? accruedIncome(def.income.pcPerHour * b.level, def.income.capHours, b.income_collected_at ?? b.created_at, now) : 0 };
    }),
    home: p.profile.home_building_id,
  });
});
