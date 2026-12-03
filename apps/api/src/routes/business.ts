import { Hono } from 'hono';
import { z } from 'zod';
import { BUSINESS_PRICES, BUSINESS_RENOVATION_PM, ErrorCode, WAGE_PM, isBusinessType, professionsAt } from '@parallel/shared';
import { businessShift } from '@parallel/economy';
import type { AppEnv } from '../env';
import { idempotencyKey, intParam, loadPlayer, parseBody, rateLimit, requireActive } from '../lib/context';
import { assertFound, fail } from '../lib/errors';
import { cityWallet, orgWallet, userWallet, walletBalance } from '../lib/game';
import { SINK, Tx, type WalletRef } from '../lib/tx';
import { getBuildingRow, type BuildingRow } from '../lib/world';
import { ensureTill, tillWallet } from '../services/business';
import { canOperate } from './construction';

/**
 * Businesses: any player can buy a workplace — from the city at a fixed price, or from another player who put it up
 * for sale. Employees' shifts there bring the owner revenue; the owner sets wages and keeps the till funded.
 */
export const business = new Hono<AppEnv>();

const DAY = 86_400_000;

function ownerWallet(b: Pick<BuildingRow, 'owner_type' | 'owner_id'>): WalletRef | null {
  if (b.owner_type === 'user') return userWallet(b.owner_id);
  if (b.owner_type === 'org') return orgWallet(b.owner_id);
  return null;
}

/** Price to buy it now, or null when it is not for sale. */
function askPrice(b: BuildingRow): number | null {
  if (b.status !== 'active' || !isBusinessType(b.type)) return null;
  if (b.owner_type === 'system' || b.owner_type === 'city') return BUSINESS_PRICES[b.type] ?? null;
  return b.sale_price;
}

business.get('/buildings/:id/business', async (c) => {
  const id = intParam(c, 'id');
  const db = c.var.db;
  const b = assertFound(await getBuildingRow(db, id), 'building');
  if (!isBusinessType(b.type)) return c.json({ business: null });
  const cfg = c.var.cfg;
  const owner =
    b.owner_type === 'user'
      ? await db.prepare('SELECT name, public_id AS publicId FROM player_profiles WHERE user_id = ?').bind(b.owner_id).first<{ name: string; publicId: string }>()
      : b.owner_type === 'org'
        ? await db.prepare('SELECT name, id FROM organizations WHERE id = ?').bind(b.owner_id).first<{ name: string; id: number }>()
        : null;
  const city = b.city_id ? await db.prepare('SELECT tax_bp FROM cities WHERE id = ?').bind(b.city_id).first<{ tax_bp: number }>() : null;
  const reno = (await db.prepare('SELECT renovation FROM building_interiors WHERE building_id = ? AND unit = 0').bind(id).first<{ renovation: number }>())?.renovation ?? 0;
  // An example for a standard 140 PC shift at a perfect score, so players see how the money splits.
  const example = businessShift({ pay: 140, level: b.level, wagePm: b.wage_pm, taxBp: city?.tax_bp ?? 0, revenuePm: cfg.businessRevenuePm + BUSINESS_RENOVATION_PM * reno, perLevelPm: cfg.businessRevenuePerLevelPm });
  const dto: Record<string, unknown> = {
    buildingId: b.id,
    type: b.type,
    level: b.level,
    renovation: reno,
    ownerType: b.owner_type,
    owner: owner ? { name: owner.name, ...('publicId' in owner ? { publicId: owner.publicId } : { orgId: owner.id }) } : null,
    price: askPrice(b),
    wagePm: b.owner_type === 'user' || b.owner_type === 'org' ? b.wage_pm : null,
    professions: professionsAt(b.type),
    example,
    taxBp: city?.tax_bp ?? 0,
    mine: false,
  };
  if (c.var.user && (b.owner_type === 'user' || b.owner_type === 'org')) {
    const p = await loadPlayer(c);
    const actor = await canOperate(db, p, b.owner_type, b.owner_id, 'manage_assets');
    if (actor) {
      const [till, stats, active] = await db.batch([
        db.prepare("SELECT balance FROM wallets WHERE owner_type = 'system' AND owner_id = ? AND kind = 'till'").bind(id),
        db
          .prepare("SELECT COUNT(*) AS shifts, COALESCE(SUM(revenue), 0) AS revenue, COALESCE(SUM(tax), 0) AS tax, COALESCE(SUM(wage), 0) AS wages, COUNT(DISTINCT user_id) AS workers FROM job_shifts WHERE building_id = ? AND status = 'completed' AND completed_at >= ? AND revenue IS NOT NULL")
          .bind(id, c.var.now - DAY),
        db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(reserved), 0) AS held FROM job_shifts WHERE building_id = ? AND status = 'active'").bind(id),
      ]);
      const s = stats!.results[0] as { shifts: number; revenue: number; tax: number; wages: number; workers: number };
      const a = active!.results[0] as { n: number; held: number };
      Object.assign(dto, {
        mine: true,
        salePrice: b.sale_price,
        till: (till!.results[0] as { balance: number } | undefined)?.balance ?? 0,
        // the till must hold at least one full wage for someone to start a shift
        minTill: Math.floor((140 * b.wage_pm) / 1000),
        today: { ...s, profit: s.revenue - s.tax - s.wages },
        working: a.n,
        held: a.held,
      });
    }
  }
  return c.json({ business: dto });
});

business.post('/buildings/:id/buy', async (c) => {
  requireActive(c);
  rateLimit(`bizbuy:${c.var.user!.id}`, 10, c.var.now);
  const id = intParam(c, 'id');
  const db = c.var.db;
  const cfg = c.var.cfg;
  const now = c.var.now;
  const p = await loadPlayer(c);
  const b = assertFound(await getBuildingRow(db, id), 'building');
  if (b.owner_type === 'user' && b.owner_id === p.user.id) fail(ErrorCode.BAD_REQUEST, 'You already own it');
  const price = askPrice(b);
  if (price === null) return fail(ErrorCode.INVALID_STATE, 'This building is not for sale');
  const [owned, busy, running] = await db.batch([
    db.prepare("SELECT COUNT(*) AS n FROM buildings WHERE owner_type = 'user' AND owner_id = ? AND acquired_at IS NOT NULL").bind(p.user.id),
    db.prepare("SELECT COUNT(*) AS n FROM job_shifts WHERE building_id = ? AND status = 'active' AND expires_at >= ?").bind(id, now),
    db.prepare("SELECT COUNT(*) AS n FROM production_batches WHERE building_id = ? AND status = 'running'").bind(id),
  ]);
  if ((owned!.results[0] as { n: number }).n >= cfg.businessMaxOwned) fail(ErrorCode.LIMIT_REACHED, `You can own at most ${cfg.businessMaxOwned} businesses`);
  if ((busy!.results[0] as { n: number }).n > 0) fail(ErrorCode.BUSY, 'People are working a shift there — try again in a few minutes');
  if ((running!.results[0] as { n: number }).n > 0) fail(ErrorCode.BUSY, 'Wait for production to finish');
  if ((await walletBalance(db, userWallet(p.user.id))) < price) fail(ErrorCode.INSUFFICIENT_FUNDS, 'Not enough PC');
  const seller = ownerWallet(b);
  const key = idempotencyKey(c, `bizbuy:${id}:${b.acquired_at ?? 0}`);
  const tx = new Tx(db, now);
  // Ownership must not have changed since we read it (another buyer, a price change, a gift).
  tx.sql(
    "UPDATE buildings SET owner_type = 'user', owner_id = ?, sale_price = NULL, acquired_at = ?, wage_pm = ?, updated_at = ? WHERE id = ? AND owner_type = ? AND owner_id = ? AND COALESCE(sale_price, 0) = ?",
    p.user.id, now, WAGE_PM.default, now, id, b.owner_type, b.owner_id, b.sale_price ?? 0,
  ).assertChanged();
  if (b.plot_id) tx.sql("UPDATE land_plots SET owner_type = 'user', owner_id = ? WHERE id = ?", p.user.id, b.plot_id);
  ensureTill(tx, id);
  if (seller) {
    // From a player: the seller gets the price minus a fee, and takes the cash left in the till.
    const fee = Math.floor((price * cfg.businessSaleFeeBp) / 10_000);
    tx.transfer({ from: userWallet(p.user.id), to: seller, amount: price - fee, type: 'business_sale', key, group: key, initiator: p.user.id, ref: ['building', id] });
    tx.transfer({ from: userWallet(p.user.id), to: SINK, amount: fee, type: 'business_sale_fee', key: `${key}:fee`, group: key, ref: ['building', id] });
    const till = await walletBalance(db, tillWallet(id));
    tx.transfer({ from: tillWallet(id), to: seller, amount: till, type: 'till_payout', key: `${key}:till`, group: key, ref: ['building', id] });
    if (b.owner_type === 'user') tx.notify(b.owner_id, 'business_sold', { buildingId: id, buyer: p.profile.name, price, fee });
  } else {
    tx.transfer({ from: userWallet(p.user.id), to: b.city_id ? cityWallet(b.city_id) : SINK, amount: price, type: 'business_purchase', key, group: key, initiator: p.user.id, ref: ['building', id] });
  }
  tx.worldChange(b.cx, b.cy, 'building_transfer', id);
  tx.audit(p.user.id, 'business.buy', 'building', id, { price, from: `${b.owner_type}:${b.owner_id}` });
  await tx.commit({ onAssert: ErrorCode.CONFLICT, onUnique: ErrorCode.CONFLICT, message: 'Someone else changed the deal — reopen the card' });
  return c.json({ buildingId: id, price });
});

business.put('/buildings/:id/business', async (c) => {
  requireActive(c);
  const id = intParam(c, 'id');
  const body = await parseBody(c, z.object({ wagePm: z.number().int().min(WAGE_PM.min).max(WAGE_PM.max).optional(), salePrice: z.number().int().min(1).max(100_000_000).nullable().optional() }));
  const db = c.var.db;
  const p = await loadPlayer(c);
  const b = assertFound(await getBuildingRow(db, id), 'building');
  if (!isBusinessType(b.type)) fail(ErrorCode.BAD_REQUEST, 'Not a business');
  if (!(await canOperate(db, p, b.owner_type, b.owner_id, 'manage_assets'))) fail(ErrorCode.NOT_OWNER, 'You do not manage this business');
  const tx = new Tx(db, c.var.now);
  if (body.wagePm !== undefined) tx.sql('UPDATE buildings SET wage_pm = ?, updated_at = ? WHERE id = ?', body.wagePm, c.var.now, id);
  if (body.salePrice !== undefined) tx.sql('UPDATE buildings SET sale_price = ?, updated_at = ? WHERE id = ?', body.salePrice, c.var.now, id);
  if (!tx.stmts.length) fail(ErrorCode.BAD_REQUEST, 'Nothing to change');
  tx.audit(p.user.id, 'business.terms', 'building', id, body);
  await tx.commit();
  return c.json({ ok: true });
});

business.post('/buildings/:id/till', async (c) => {
  requireActive(c);
  const id = intParam(c, 'id');
  const { action, amount } = await parseBody(c, z.object({ action: z.enum(['deposit', 'withdraw']), amount: z.number().int().min(1).max(100_000_000) }));
  const db = c.var.db;
  const p = await loadPlayer(c);
  const b = assertFound(await getBuildingRow(db, id), 'building');
  if (!isBusinessType(b.type)) fail(ErrorCode.BAD_REQUEST, 'Not a business');
  const actor = await canOperate(db, p, b.owner_type, b.owner_id, 'manage_assets');
  if (!actor) return fail(ErrorCode.NOT_OWNER, 'You do not manage this business');
  const key = idempotencyKey(c, `till:${id}:${action}`);
  const tx = new Tx(db, c.var.now);
  if (actor.guard) tx.assert(actor.guard.sql, ...actor.guard.params);
  ensureTill(tx, id);
  const [from, to] = action === 'deposit' ? [actor.wallet, tillWallet(id)] : [tillWallet(id), actor.wallet];
  tx.transfer({ from, to, amount, type: `till_${action}`, key, initiator: p.user.id, ref: ['building', id] });
  await tx.commit({ onCheck: ErrorCode.INSUFFICIENT_FUNDS, onUnique: ErrorCode.CONFLICT, message: action === 'deposit' ? 'Not enough PC' : 'Not that much in the till' });
  return c.json({ till: await walletBalance(db, tillWallet(id)) });
});

/** Businesses for sale (city-owned and listed by players), cheapest first. */
business.get('/business/market', async (c) => {
  const rows = await c.var.db
    .prepare("SELECT * FROM buildings WHERE status = 'active' AND (owner_type IN ('system', 'city') OR sale_price IS NOT NULL) ORDER BY id LIMIT 500")
    .all<BuildingRow>();
  const items = rows.results
    .map((b) => ({ id: b.id, type: b.type, name: b.name ?? null, level: b.level, price: askPrice(b), fromPlayer: b.owner_type === 'user' || b.owner_type === 'org' }))
    .filter((r): r is typeof r & { price: number } => r.price !== null)
    .sort((a, b) => a.price - b.price);
  return c.json({ items, maxOwned: c.var.cfg.businessMaxOwned });
});
