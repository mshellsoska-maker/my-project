import { Hono, type Context } from 'hono';
import { z } from 'zod';
import {
  BUSINESS_PRICES,
  ErrorCode,
  HOME_MAX_LEVEL,
  HOME_OFFERS,
  RENOVATION_MAX,
  businessRenovationCost,
  fitsSlot,
  getItem,
  homeOfferFor,
  homeRegenPct,
  homeUpgradeCost,
  isBusinessType,
  isHomeType,
  planInterior,
  renovationCost,
  type Appearance,
} from '@parallel/shared';
import type { AppEnv } from '../env';
import { idempotencyKey, intParam, loadPlayer, parseBody, rateLimit, requireActive, type Player } from '../lib/context';
import { assertFound, fail } from '../lib/errors';
import { cityWallet, json, userWallet, walletBalance } from '../lib/game';
import { MINT, SINK, Tx } from '../lib/tx';
import { getBuildingRow, type BuildingRow } from '../lib/world';
import { canOperate } from './construction';
import { relation } from './social';
import type { RtRole } from '../realtime/ticket';

/**
 * Homes and interiors. Every building has its own interior (planInterior, seeded by building and unit). Players buy
 * a city house or an apartment, enlarge it, renovate it and furnish it; business owners renovate their premises.
 */
export const homes = new Hono<AppEnv>();

interface InteriorRow {
  building_id: number;
  unit: number;
  owner_user_id: number | null;
  level: number;
  renovation: number;
  decor: string;
  visibility: 'private' | 'friends' | 'public';
  invested: number;
  acquired_at: number | null;
}

const ACTIVE_MS = 15 * 60_000;
/** Selling a home back to the city refunds this share of what was spent on it. */
const SELL_BACK_PCT = 60;

export const interiorSeed = (buildingId: number, unit: number) => buildingId * 64 + unit;

async function interiorRow(c: Context<AppEnv>, buildingId: number, unit: number) {
  return c.var.db.prepare('SELECT * FROM building_interiors WHERE building_id = ? AND unit = ?').bind(buildingId, unit).first<InteriorRow>();
}

/** Who runs this interior: a player's home, a managed business, or nobody (city property). */
async function editorOf(c: Context<AppEnv>, p: Player, b: BuildingRow, unit: number, row: InteriorRow | null): Promise<'home' | 'business' | null> {
  if (row?.owner_user_id === p.user.id) return 'home';
  if (unit === 0 && b.owner_type === 'user' && b.owner_id === p.user.id && isHomeType(b.type)) return 'home';
  if (unit === 0 && isBusinessType(b.type) && (await canOperate(c.var.db, p, b.owner_type, b.owner_id, 'manage_assets'))) return 'business';
  return null;
}

/** The owner of a home interior (bought or built), if any. */
function homeOwnerId(b: BuildingRow, unit: number, row: InteriorRow | null): number | null {
  if (row?.owner_user_id) return row.owner_user_id;
  if (unit === 0 && b.owner_type === 'user' && isHomeType(b.type)) return b.owner_id;
  return null;
}

/**
 * Who may see a building's interior, as whom, and which of its rooms they may walk into. Used by the interior
 * view and by the real-time ticket, so the room server enforces exactly what the API decided.
 */
export async function interiorAccess(c: Context<AppEnv>, id: number, unitQuery: string | undefined) {
  const db = c.var.db;
  const now = c.var.now;
  const b = assertFound(await getBuildingRow(db, id), 'building');
  const offer = homeOfferFor(b.type);
  const p = c.var.user ? await loadPlayer(c).catch(() => null) : null;
  // an apartment block without a unit: your own flat if you have one there, else the show flat
  let unit = Number(unitQuery ?? NaN);
  if (!Number.isInteger(unit) || unit < 0) {
    unit = 0;
    if (p && offer?.kind === 'apartment') {
      const mine = await db.prepare('SELECT unit FROM building_interiors WHERE building_id = ? AND owner_user_id = ?').bind(id, p.user.id).first<{ unit: number }>();
      if (mine) unit = mine.unit;
    }
  }
  if (offer && unit > offer.units) fail(ErrorCode.NOT_FOUND, 'No such apartment');
  const row = await interiorRow(c, id, unit);
  const ownerId = homeOwnerId(b, unit, row);
  const home = isHomeType(b.type);
  if (home && ownerId && ownerId !== p?.user.id) {
    const vis = row?.visibility ?? 'private';
    const rel = await relation(db, p?.user.id ?? null, ownerId);
    if (!(vis === 'public' || (vis === 'friends' && rel === 'friends'))) fail(ErrorCode.FORBIDDEN, 'This home is private');
  }
  const planInput = { type: b.type, seed: interiorSeed(id, unit), level: row?.level ?? 1, renovation: row?.renovation ?? 0, decor: json<Record<string, string>>(row?.decor, {}) };
  const plan = planInterior(planInput);
  const editor = p && plan ? await editorOf(c, p, b, unit, row) : null;
  const working = p
    ? !!(await db.prepare("SELECT 1 AS x FROM job_shifts WHERE user_id = ? AND building_id = ? AND status = 'active' AND expires_at >= ?").bind(p.user.id, id, now).first())
    : false;
  // members of the owning organization are staff in its buildings (headquarters, offices, shops)
  const member = !!p && b.owner_type === 'org' && p.profile.org_id === b.owner_id;
  const role: RtRole = editor ? 'owner' : working || member ? 'worker' : 'visitor';
  // public halls are open to everyone; staff rooms to people on a shift here and the owner; offices and vaults
  // to the owner (and managers acting for an owning organization)
  const rooms = (plan?.rooms ?? []).filter((r) => r.access === 'public' || r.access === 'private' || (r.access === 'staff' && role !== 'visitor') || role === 'owner').map((r) => r.id);
  return { b, offer, p, unit, row, ownerId, home, plan, planInput, editor, role, rooms };
}

homes.get('/buildings/:id/interior', async (c) => {
  const id = intParam(c, 'id');
  const db = c.var.db;
  const now = c.var.now;
  const { b, offer, p, unit, row, ownerId, home, plan, editor, role, rooms } = await interiorAccess(c, id, c.req.query('unit'));
  if (!plan) return c.json({ interior: null });
  // real players inside: whoever is at this building now; people on a shift here are shown at work
  const occ = await db
    .prepare(
      `SELECT pp.user_id, pp.public_id, pp.name, ca.data AS look, pp.profession,
         (SELECT 1 FROM job_shifts s WHERE s.user_id = pp.user_id AND s.building_id = ? AND s.status = 'active' AND s.expires_at >= ?) AS working
       FROM player_profiles pp LEFT JOIN character_appearance ca ON ca.user_id = pp.user_id
       WHERE pp.location_building_id = ? AND pp.last_active_at >= ? AND NOT EXISTS (SELECT 1 FROM player_trips t WHERE t.user_id = pp.user_id AND t.status = 'active' AND t.arrive_at > ?)
       ORDER BY pp.user_id LIMIT 40`,
    )
    .bind(id, now, id, now - ACTIVE_MS, now)
    .all<{ user_id: number; public_id: string; name: string; look: string | null; profession: string | null; working: number | null }>();
  // in someone's home only the owner and their guests who came over are shown; in apartments only the owner
  const people = occ.results
    .filter((r) => !home || offer?.kind !== 'apartment' || r.user_id === ownerId)
    .map((r) => ({ publicId: r.public_id, name: r.name, appearance: json<Appearance | null>(r.look, null), role: r.working ? 'worker' : r.user_id === ownerId ? 'owner' : 'visitor', profession: r.working ? r.profession : null, me: r.user_id === p?.user.id }));
  const owner = ownerId ? await db.prepare('SELECT name, public_id AS publicId FROM player_profiles WHERE user_id = ?').bind(ownerId).first<{ name: string; publicId: string }>() : null;
  const out: Record<string, unknown> = {
    buildingId: id,
    unit,
    type: b.type,
    name: b.name,
    home,
    level: plan.level,
    renovation: plan.renovation,
    decor: json(row?.decor, {}),
    seed: plan.seed,
    visibility: row?.visibility ?? 'private',
    owner,
    editor,
    occupants: people,
    // decided by the server; the client only greys out the chips
    role,
    rooms,
    // a home for sale by the city (house) or free apartments in a block
    offer: null as unknown,
  };
  if (offer && b.owner_type === 'system') {
    const taken = offer.kind === 'apartment' ? ((await db.prepare('SELECT COUNT(*) AS n FROM building_interiors WHERE building_id = ? AND owner_user_id IS NOT NULL').bind(id).first<{ n: number }>())?.n ?? 0) : 0;
    out.offer = { kind: offer.kind, price: offer.price, free: offer.units - taken, units: offer.units };
  }
  if (editor) {
    out.costs = {
      upgrade: editor === 'home' && plan.level < HOME_MAX_LEVEL ? homeUpgradeCost(plan.level) : null,
      renovate: plan.renovation < RENOVATION_MAX ? (editor === 'home' ? renovationCost(plan.renovation) : businessRenovationCost(BUSINESS_PRICES[b.type] ?? 10_000, plan.renovation)) : null,
    };
    if (editor === 'home') out.regenPct = homeRegenPct(c.var.cfg.homeRegenBonusPct, plan.level, plan.renovation, json(row?.decor, {}));
    out.sellBack = row?.owner_user_id === p!.user.id ? Math.floor((row.invested * SELL_BACK_PCT) / 100) : null;
  }
  return c.json({ interior: out });
});

homes.post('/buildings/:id/home/buy', async (c) => {
  requireActive(c);
  rateLimit(`homebuy:${c.var.user!.id}`, 10, c.var.now);
  const id = intParam(c, 'id');
  const db = c.var.db;
  const now = c.var.now;
  const p = await loadPlayer(c);
  const b = assertFound(await getBuildingRow(db, id), 'building');
  const offer = homeOfferFor(b.type);
  if (!offer || b.owner_type !== 'system' || b.status !== 'active') return fail(ErrorCode.INVALID_STATE, 'This home is not for sale');
  if (await db.prepare('SELECT 1 AS x FROM building_interiors WHERE owner_user_id = ?').bind(p.user.id).first()) fail(ErrorCode.LIMIT_REACHED, 'You already own a home — sell it first');
  let unit = 0;
  if (offer.kind === 'apartment') {
    const taken = new Set((await db.prepare('SELECT unit FROM building_interiors WHERE building_id = ?').bind(id).all<{ unit: number }>()).results.map((r) => r.unit));
    unit = Array.from({ length: offer.units }, (_, i) => i + 1).find((u) => !taken.has(u)) ?? 0;
    if (!unit) fail(ErrorCode.LIMIT_REACHED, 'No free apartments in this building');
  }
  if ((await walletBalance(db, userWallet(p.user.id))) < offer.price) fail(ErrorCode.INSUFFICIENT_FUNDS, 'Not enough PC');
  const key = idempotencyKey(c, `homebuy:${id}:${unit}`);
  const tx = new Tx(db, now);
  if (offer.kind === 'house') tx.sql("UPDATE buildings SET owner_type = 'user', owner_id = ?, acquired_at = ?, updated_at = ? WHERE id = ? AND owner_type = 'system'", p.user.id, now, now, id).assertChanged();
  tx.sql(
    `INSERT INTO building_interiors (building_id, unit, owner_user_id, level, renovation, decor, visibility, invested, acquired_at, updated_at) VALUES (?, ?, ?, 1, 0, '{}', 'private', ?, ?, ?)
     ON CONFLICT (building_id, unit) DO UPDATE SET owner_user_id = excluded.owner_user_id, invested = excluded.invested, acquired_at = excluded.acquired_at, updated_at = excluded.updated_at
     WHERE building_interiors.owner_user_id IS NULL`,
    id, unit, p.user.id, offer.price, now, now,
  ).assertChanged();
  tx.transfer({ from: userWallet(p.user.id), to: b.city_id ? cityWallet(b.city_id) : SINK, amount: offer.price, type: 'home_purchase', key, initiator: p.user.id, ref: ['building', id] });
  // this is where the player lives now
  tx.sql('UPDATE player_profiles SET home_building_id = ?, updated_at = ? WHERE user_id = ?', id, now, p.user.id);
  if (offer.kind === 'house') tx.worldChange(b.cx, b.cy, 'building_transfer', id);
  tx.audit(p.user.id, 'home.buy', 'building', id, { unit, price: offer.price });
  await tx.commit({ onUnique: ErrorCode.LIMIT_REACHED, onAssert: ErrorCode.CONFLICT, message: 'Someone was faster — try another home' });
  return c.json({ buildingId: id, unit, price: offer.price });
});

homes.post('/homes/mine/sell', async (c) => {
  requireActive(c);
  const db = c.var.db;
  const now = c.var.now;
  const p = await loadPlayer(c);
  const row = assertFound(await db.prepare('SELECT * FROM building_interiors WHERE owner_user_id = ?').bind(p.user.id).first<InteriorRow>(), 'home');
  const b = assertFound(await getBuildingRow(db, row.building_id), 'building');
  const refund = Math.floor((row.invested * SELL_BACK_PCT) / 100);
  const decor = json<Record<string, string>>(row.decor, {});
  const tx = new Tx(db, now);
  tx.sql('DELETE FROM building_interiors WHERE building_id = ? AND unit = ? AND owner_user_id = ?', row.building_id, row.unit, p.user.id).assertChanged();
  if (row.unit === 0) tx.sql("UPDATE buildings SET owner_type = 'system', owner_id = 0, acquired_at = NULL, updated_at = ? WHERE id = ? AND owner_type = 'user' AND owner_id = ?", now, b.id, p.user.id);
  // furniture goes back to the inventory
  const back = new Map<string, number>();
  for (const it of Object.values(decor)) back.set(it, (back.get(it) ?? 0) + 1);
  for (const [it, n] of back) tx.addItem({ type: 'user', id: p.user.id }, it, n, 'earned');
  tx.transfer({ from: MINT, to: userWallet(p.user.id), amount: refund, type: 'home_sale', key: `homesell:${row.building_id}:${row.unit}:${row.acquired_at ?? 0}`, initiator: p.user.id, ref: ['building', b.id] });
  if (row.unit === 0) tx.worldChange(b.cx, b.cy, 'building_transfer', b.id);
  tx.audit(p.user.id, 'home.sell', 'building', b.id, { unit: row.unit, refund });
  await tx.commit({ onUnique: ErrorCode.CONFLICT });
  return c.json({ refund });
});

/** Loads an interior the caller may change, creating its row on first change. */
async function editable(c: Context<AppEnv>, id: number, unit: number) {
  const p = await loadPlayer(c);
  const b = assertFound(await getBuildingRow(c.var.db, id), 'building');
  const row = await interiorRow(c, id, unit);
  const editor = await editorOf(c, p, b, unit, row);
  if (!editor) return fail(ErrorCode.NOT_OWNER, 'You do not own this interior');
  const ensure = (tx: Tx) => tx.sql("INSERT OR IGNORE INTO building_interiors (building_id, unit, decor, updated_at) VALUES (?, ?, '{}', ?)", id, unit, c.var.now);
  return { p, b, row, editor, ensure, level: row?.level ?? 1, renovation: row?.renovation ?? 0, decor: json<Record<string, string>>(row?.decor, {}) };
}

const UnitSchema = z.object({ unit: z.number().int().min(0).max(64).default(0) });

homes.post('/buildings/:id/interior/upgrade', async (c) => {
  requireActive(c);
  const id = intParam(c, 'id');
  const { unit } = await parseBody(c, UnitSchema);
  const e = await editable(c, id, unit);
  if (e.editor !== 'home') fail(ErrorCode.BAD_REQUEST, 'Only homes grow rooms');
  if (e.level >= HOME_MAX_LEVEL) fail(ErrorCode.LIMIT_REACHED, 'Maximum level');
  const cost = homeUpgradeCost(e.level);
  const tx = new Tx(c.var.db, c.var.now);
  e.ensure(tx);
  tx.sql('UPDATE building_interiors SET level = level + 1, invested = invested + ?, updated_at = ? WHERE building_id = ? AND unit = ? AND level = ?', cost.pc, c.var.now, id, unit, e.level).assertChanged();
  tx.transfer({ from: userWallet(e.p.user.id), to: SINK, amount: cost.pc, type: 'home_upgrade', key: idempotencyKey(c, `homeup:${id}:${unit}:${e.level}`), initiator: e.p.user.id, ref: ['building', id] });
  for (const [k, v] of Object.entries(cost.items)) tx.removeItem({ type: 'user', id: e.p.user.id }, k, v);
  await tx.commit({ onAssert: ErrorCode.INSUFFICIENT_ITEMS, message: 'Not enough materials' });
  return c.json({ level: e.level + 1 });
});

homes.post('/buildings/:id/interior/renovate', async (c) => {
  requireActive(c);
  const id = intParam(c, 'id');
  const { unit } = await parseBody(c, UnitSchema);
  const e = await editable(c, id, unit);
  if (e.renovation >= RENOVATION_MAX) fail(ErrorCode.LIMIT_REACHED, 'Fully renovated');
  const home = e.editor === 'home';
  const cost = home ? renovationCost(e.renovation) : businessRenovationCost(BUSINESS_PRICES[e.b.type] ?? 10_000, e.renovation);
  // a business pays from its owner's wallet (player or organization), with their materials
  const actor = home ? null : await canOperate(c.var.db, e.p, e.b.owner_type, e.b.owner_id, 'manage_assets');
  const wallet = actor ? actor.wallet : userWallet(e.p.user.id);
  const items = actor ? actor.items : { type: 'user' as const, id: e.p.user.id };
  const tx = new Tx(c.var.db, c.var.now);
  if (actor?.guard) tx.assert(actor.guard.sql, ...actor.guard.params);
  e.ensure(tx);
  tx.sql('UPDATE building_interiors SET renovation = renovation + 1, invested = invested + ?, updated_at = ? WHERE building_id = ? AND unit = ? AND renovation = ?', home ? cost.pc : 0, c.var.now, id, unit, e.renovation).assertChanged();
  tx.transfer({ from: wallet, to: SINK, amount: cost.pc, type: 'renovation', key: idempotencyKey(c, `renovate:${id}:${unit}:${e.renovation}`), initiator: e.p.user.id, ref: ['building', id] });
  if (items) for (const [k, v] of Object.entries(cost.items)) tx.removeItem(items, k, v);
  await tx.commit({ onAssert: ErrorCode.INSUFFICIENT_ITEMS, message: 'Not enough materials' });
  return c.json({ renovation: e.renovation + 1 });
});

homes.put('/buildings/:id/interior/decor', async (c) => {
  requireActive(c);
  rateLimit(`decor:${c.var.user!.id}`, 60, c.var.now);
  const id = intParam(c, 'id');
  const body = await parseBody(c, UnitSchema.extend({ slot: z.string().max(32), itemId: z.string().max(40).nullable() }));
  const e = await editable(c, id, body.unit);
  if (e.editor !== 'home') fail(ErrorCode.BAD_REQUEST, 'Furniture goes into homes');
  const plan = planInterior({ type: e.b.type, seed: interiorSeed(id, body.unit), level: e.level, renovation: e.renovation })!;
  const slot = plan.slots.find((s) => s.id === body.slot);
  if (!slot) return fail(ErrorCode.BAD_REQUEST, 'No such spot');
  if (body.itemId && (!getItem(body.itemId) || !fitsSlot(body.itemId, slot))) fail(ErrorCode.BAD_REQUEST, 'This does not fit here');
  const prev = e.decor[body.slot] ?? null;
  if (prev === body.itemId) return c.json({ decor: e.decor });
  const next = { ...e.decor };
  if (body.itemId) next[body.slot] = body.itemId;
  else delete next[body.slot];
  const me = { type: 'user' as const, id: e.p.user.id };
  const tx = new Tx(c.var.db, c.var.now);
  e.ensure(tx);
  // optimistic: the decor must be what we read
  tx.sql('UPDATE building_interiors SET decor = ?, updated_at = ? WHERE building_id = ? AND unit = ? AND decor = ?', JSON.stringify(next), c.var.now, id, body.unit, JSON.stringify(e.decor)).assertChanged();
  if (prev) tx.addItem(me, prev, 1, 'earned');
  if (body.itemId) tx.removeItem(me, body.itemId, 1);
  await tx.commit({ onAssert: ErrorCode.INSUFFICIENT_ITEMS, message: 'You do not have this item' });
  return c.json({ decor: next });
});

homes.put('/buildings/:id/interior/visibility', async (c) => {
  requireActive(c);
  const id = intParam(c, 'id');
  const body = await parseBody(c, UnitSchema.extend({ visibility: z.enum(['private', 'friends', 'public']) }));
  const e = await editable(c, id, body.unit);
  if (e.editor !== 'home') fail(ErrorCode.BAD_REQUEST, 'Businesses are always open to visitors');
  const tx = new Tx(c.var.db, c.var.now);
  e.ensure(tx);
  tx.sql('UPDATE building_interiors SET visibility = ?, updated_at = ? WHERE building_id = ? AND unit = ?', body.visibility, c.var.now, id, body.unit);
  await tx.commit();
  return c.json({ visibility: body.visibility });
});

/** The caller's homes: the one they bought and those they built. */
homes.get('/homes/mine', async (c) => {
  const p = await loadPlayer(c);
  const db = c.var.db;
  const rows = await db
    .prepare(
      `SELECT b.id AS buildingId, i.unit, b.type, b.name, i.level, i.renovation, i.decor FROM building_interiors i JOIN buildings b ON b.id = i.building_id WHERE i.owner_user_id = ?
       UNION ALL
       SELECT b.id, 0, b.type, b.name, COALESCE(i.level, 1), COALESCE(i.renovation, 0), COALESCE(i.decor, '{}') FROM buildings b LEFT JOIN building_interiors i ON i.building_id = b.id AND i.unit = 0
       WHERE b.owner_type = 'user' AND b.owner_id = ? AND b.type IN ('house', 'cottage', 'apartment_block', 'tower_block')`,
    )
    .bind(p.user.id, p.user.id)
    .all<{ buildingId: number; unit: number; type: string; name: string | null; level: number; renovation: number; decor: string }>();
  return c.json({
    homes: rows.results.map((r) => ({ ...r, decor: json(r.decor, {}), regenPct: homeRegenPct(c.var.cfg.homeRegenBonusPct, r.level, r.renovation, json(r.decor, {})) })),
    residence: p.profile.home_building_id,
  });
});

/** Homes for sale from the city: free houses and apartment blocks with free units, cheapest first. */
homes.get('/homes/market', async (c) => {
  const db = c.var.db;
  const types = Object.keys(HOME_OFFERS);
  const rows = await db
    .prepare(
      `SELECT b.id, b.type, b.name, (SELECT COUNT(*) FROM building_interiors i WHERE i.building_id = b.id AND i.owner_user_id IS NOT NULL) AS taken
       FROM buildings b WHERE b.owner_type = 'system' AND b.status = 'active' AND b.type IN (${types.map(() => '?').join(',')}) ORDER BY b.id`,
    )
    .bind(...types)
    .all<{ id: number; type: string; name: string | null; taken: number }>();
  const items = rows.results
    .map((r) => {
      const o = HOME_OFFERS[r.type]!;
      return { id: r.id, type: r.type, name: r.name, kind: o.kind, price: o.price, free: o.units - r.taken, units: o.units };
    })
    .filter((r) => r.free > 0)
    .sort((a, b) => a.price - b.price || a.id - b.id);
  return c.json({ items });
});
