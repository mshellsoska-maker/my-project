import { Hono } from 'hono';
import { z } from 'zod';
import { feeBp } from '@parallel/economy';
import {
  BuyListingSchema,
  ConfirmTradeSchema,
  CreateListingSchema,
  CreateTradeSchema,
  ErrorCode,
  UpdateTradeSchema,
  getItem,
  utcDay,
  type ListingDTO,
  type TradeDTO,
} from '@parallel/shared';
import type { Db } from '@parallel/database';
import type { AppEnv } from '../env';
import { idempotencyKey, intParam, loadPlayer, parseBody, perksOf, rateLimit, requireActive, requireFlag, requireUser } from '../lib/context';
import { assertFound, fail } from '../lib/errors';
import { isBlocked, orgWallet, profileByPublicId, propagateTaint, userWallet, walletBalance } from '../lib/game';
import { ESCROW, SINK, Tx, type Cond, type Provenance } from '../lib/tx';
import { requireOrgPerm, permGuard } from '../lib/orgs';

function priceBandOk(itemId: string, price: number, band: number): boolean {
  const v = getItem(itemId)?.value ?? 0;
  if (v <= 0) return price <= 1_000_000;
  return price >= Math.max(1, Math.floor(v / band)) && price <= v * band;
}

function priceHistory(tx: Tx, itemId: string, price: number, volume: number) {
  tx.sql(
    `INSERT INTO price_history (item_id, day, open, high, low, close, volume) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (item_id, day) DO UPDATE SET high = MAX(high, excluded.high), low = MIN(low, excluded.low), close = excluded.close, volume = volume + excluded.volume`,
    itemId, utcDay(tx.now), price, price, price, price, volume,
  );
}

// ======================= Marketplace (fixed-price listings) =======================

export const market = new Hono<AppEnv>();

interface ListingRow {
  id: number;
  seller_type: 'user' | 'org';
  seller_id: number;
  seller_user_id: number;
  item_id: string;
  qty_total: number;
  qty_remaining: number;
  price_per_unit: number;
  status: string;
  provenance: Provenance;
  created_at: number;
  expires_at: number;
  seller_name?: string;
  seller_public?: string | null;
}

function listingDTO(r: ListingRow, viewer: number | null): ListingDTO {
  return {
    id: r.id,
    itemId: r.item_id,
    qty: r.qty_remaining,
    pricePerUnit: r.price_per_unit,
    seller: { publicId: r.seller_public ?? null, name: r.seller_name ?? '?', type: r.seller_type },
    createdAt: r.created_at,
    expiresAt: r.expires_at,
    mine: viewer !== null && r.seller_user_id === viewer,
  };
}

const LISTING_SELECT = `SELECT l.*, CASE l.seller_type WHEN 'user' THEN (SELECT name FROM player_profiles WHERE user_id = l.seller_id) ELSE (SELECT name FROM organizations WHERE id = l.seller_id) END AS seller_name,
  CASE l.seller_type WHEN 'user' THEN (SELECT public_id FROM player_profiles WHERE user_id = l.seller_id) END AS seller_public FROM market_listings l`;

market.get('/listings', async (c) => {
  const q = c.req.query();
  const now = c.var.now;
  const where = ["l.status = 'active'", 'l.expires_at > ?', 'l.qty_remaining > 0'];
  const params: unknown[] = [now];
  if (q.itemId && /^[a-z0-9_]{2,40}$/.test(q.itemId)) {
    where.push('l.item_id = ?');
    params.push(q.itemId);
  }
  if (q.category) {
    const ids = [...new Set((await import('@parallel/shared')).ITEMS.filter((i) => i.category === q.category).map((i) => i.id))];
    if (!ids.length) return c.json({ items: [], nextCursor: null });
    where.push(`l.item_id IN (${ids.map(() => '?').join(',')})`);
    params.push(...ids);
  }
  const cursor = Number(q.cursor ?? 0);
  if (cursor > 0) {
    where.push('l.id < ?');
    params.push(cursor);
  }
  const order = q.sort === 'price' ? 'l.price_per_unit ASC, l.id DESC' : 'l.id DESC';
  const rows = await c.var.db.prepare(`${LISTING_SELECT} WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT 30`).bind(...params).all<ListingRow>();
  const viewer = c.var.user?.id ?? null;
  return c.json({ items: rows.results.map((r) => listingDTO(r, viewer)), nextCursor: rows.results.length === 30 && q.sort !== 'price' ? rows.results[29]!.id : null });
});

market.get('/mine', async (c) => {
  const u = requireUser(c);
  const rows = await c.var.db.prepare(`${LISTING_SELECT} WHERE l.seller_user_id = ? AND l.status = 'active' ORDER BY l.id DESC LIMIT 50`).bind(u.id).all<ListingRow>();
  const hist = await c.var.db.prepare('SELECT * FROM market_transactions WHERE buyer_user_id = ? OR seller_user_id = ? ORDER BY id DESC LIMIT 30').bind(u.id, u.id).all();
  return c.json({ listings: rows.results.map((r) => listingDTO(r, u.id)), history: hist.results });
});

market.get('/prices/:itemId', async (c) => {
  const itemId = c.req.param('itemId');
  const rows = await c.var.db.prepare('SELECT day, open, high, low, close, volume FROM price_history WHERE item_id = ? ORDER BY day DESC LIMIT 60').bind(itemId).all();
  return c.json({ itemId, value: getItem(itemId)?.value ?? null, history: rows.results.reverse() });
});

market.post('/listings', async (c) => {
  requireActive(c);
  rateLimit(`listing:${c.var.user!.id}`, 20, c.var.now);
  const body = await parseBody(c, CreateListingSchema.extend({ asOrg: z.boolean().default(false) }));
  const item = getItem(body.itemId);
  if (!item?.tradable) return fail(ErrorCode.BAD_REQUEST, 'This item cannot be traded');
  const cfg = c.var.cfg;
  if (!priceBandOk(body.itemId, body.pricePerUnit, cfg.marketPriceBand)) fail(ErrorCode.VALIDATION, `Price must be between ${Math.max(1, Math.floor(item.value / cfg.marketPriceBand))} and ${item.value * cfg.marketPriceBand} PC`);
  const p = await loadPlayer(c);
  const db = c.var.db;
  let seller: { type: 'user' | 'org'; id: number } = { type: 'user', id: p.user.id };
  let guard: Cond | undefined;
  if (body.asOrg) {
    const m = await requireOrgPerm(db, p.user.id, 'manage_assets');
    seller = { type: 'org', id: m.orgId };
    guard = permGuard(p.user.id, m.orgId, 'manage_assets');
  }
  const active = await db.prepare("SELECT COUNT(*) AS n FROM market_listings WHERE seller_user_id = ? AND status = 'active'").bind(p.user.id).first<{ n: number }>();
  const maxListings = cfg.marketMaxActiveListings + perksOf(c, p).listingsBonus;
  if ((active?.n ?? 0) >= maxListings) fail(ErrorCode.LIMIT_REACHED, `Up to ${maxListings} active listings`);
  const prov = await db.prepare('SELECT provenance FROM inventory WHERE owner_type = ? AND owner_id = ? AND item_id = ?').bind(seller.type, seller.id, body.itemId).first<{ provenance: string }>();
  const now = c.var.now;
  const tx = new Tx(db, now);
  if (guard) tx.assert(guard.sql, ...guard.params);
  tx.removeItem(seller, body.itemId, body.qty);
  tx.sql(
    "INSERT INTO market_listings (seller_type, seller_id, seller_user_id, item_id, qty_total, qty_remaining, price_per_unit, status, provenance, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)",
    seller.type, seller.id, p.user.id, body.itemId, body.qty, body.qty, body.pricePerUnit, prov?.provenance ?? 'earned', now, now + cfg.marketListingDays * 86400_000,
  );
  await tx.commit({ onAssert: ErrorCode.INSUFFICIENT_ITEMS, message: 'Not enough items' });
  return c.json({ ok: true }, 201);
});

market.post('/listings/:id/buy', async (c) => {
  requireActive(c);
  rateLimit(`buy:${c.var.user!.id}`, 30, c.var.now);
  const id = intParam(c, 'id');
  const { qty } = await parseBody(c, BuyListingSchema);
  const db = c.var.db;
  const now = c.var.now;
  const p = await loadPlayer(c);
  const l = assertFound(await db.prepare(`${LISTING_SELECT} WHERE l.id = ?`).bind(id).first<ListingRow>(), 'listing');
  if (l.status !== 'active' || l.expires_at <= now) fail(ErrorCode.INVALID_STATE, 'This listing is no longer available');
  if (l.seller_user_id === p.user.id) fail(ErrorCode.BAD_REQUEST, 'You cannot buy your own listing');
  if (qty > l.qty_remaining) fail(ErrorCode.INVALID_STATE, `Only ${l.qty_remaining} left`);
  if (await isBlocked(db, p.user.id, l.seller_user_id)) fail(ErrorCode.FORBIDDEN, 'Interaction blocked');
  const total = l.price_per_unit * qty;
  const fee = feeBp(total, c.var.cfg.marketFeeBp);
  if ((await walletBalance(db, userWallet(p.user.id))) < total) fail(ErrorCode.INSUFFICIENT_FUNDS, 'Not enough PC');
  const key = idempotencyKey(c, `listing:${id}`);
  const sellerWallet = l.seller_type === 'org' ? orgWallet(l.seller_id) : userWallet(l.seller_id);
  const tx = new Tx(db, now);
  tx.sql(
    "UPDATE market_listings SET qty_remaining = qty_remaining - ?, status = CASE WHEN qty_remaining - ? = 0 THEN 'sold' ELSE status END, closed_at = CASE WHEN qty_remaining - ? = 0 THEN ? ELSE closed_at END WHERE id = ? AND status = 'active' AND qty_remaining >= ? AND expires_at > ?",
    qty, qty, qty, now, id, qty, now,
  ).assertChanged();
  tx.transfer({ from: userWallet(p.user.id), to: sellerWallet, amount: total - fee, type: 'market_sale', key, group: key, initiator: p.user.id, ref: ['listing', id], memo: l.item_id });
  tx.transfer({ from: userWallet(p.user.id), to: SINK, amount: fee, type: 'market_fee', key: `${key}:fee`, group: key, initiator: p.user.id, ref: ['listing', id] });
  tx.addItem({ type: 'user', id: p.user.id }, l.item_id, qty, l.provenance);
  tx.sql('INSERT INTO market_transactions (listing_id, buyer_user_id, seller_user_id, item_id, qty, price_per_unit, fee, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', id, p.user.id, l.seller_user_id, l.item_id, qty, l.price_per_unit, fee, now);
  priceHistory(tx, l.item_id, l.price_per_unit, qty);
  propagateTaint(tx, p.user.id, l.seller_user_id);
  tx.notify(l.seller_user_id, 'market_sold', { itemId: l.item_id, qty, total: total - fee, buyer: p.profile.name });
  await tx.commit({ onAssert: ErrorCode.CONFLICT, onUnique: ErrorCode.CONFLICT, message: 'Listing changed or purchase already processed' });
  return c.json({ itemId: l.item_id, qty, total, fee });
});

market.delete('/listings/:id', async (c) => {
  requireActive(c);
  const id = intParam(c, 'id');
  const db = c.var.db;
  const u = requireUser(c);
  const l = assertFound(await db.prepare('SELECT * FROM market_listings WHERE id = ?').bind(id).first<ListingRow>(), 'listing');
  if (l.seller_user_id !== u.id) fail(ErrorCode.NOT_OWNER);
  if (l.status !== 'active') fail(ErrorCode.INVALID_STATE, 'Listing is not active');
  const tx = new Tx(db, c.var.now);
  tx.sql("UPDATE market_listings SET status = CASE WHEN expires_at <= ? THEN 'expired' ELSE 'cancelled' END, qty_remaining = 0, closed_at = ? WHERE id = ? AND status = 'active' AND qty_remaining = ?", c.var.now, c.var.now, id, l.qty_remaining).assertChanged();
  tx.addItem({ type: l.seller_type, id: l.seller_id }, l.item_id, l.qty_remaining, l.provenance);
  await tx.commit();
  return c.json({ ok: true, returned: l.qty_remaining });
});

// ======================= Commodity exchange (limit order book) =======================

export const exchange = new Hono<AppEnv>();

const EXCHANGE_FEE_BP = 200;
const MAX_FILLS = 3;

function exchangeable(itemId: string) {
  const i = getItem(itemId);
  return !!i && i.tradable && (i.category === 'material' || i.category === 'food');
}

exchange.get('/:itemId', async (c) => {
  requireFlag(c, 'exchange');
  const itemId = c.req.param('itemId');
  if (!exchangeable(itemId)) fail(ErrorCode.BAD_REQUEST, 'Not an exchange commodity');
  const db = c.var.db;
  const [bids, asks, hist, mine] = await db.batch([
    db.prepare("SELECT price, SUM(qty_remaining) AS qty, COUNT(*) AS orders FROM exchange_orders WHERE item_id = ? AND side = 'buy' AND status = 'open' GROUP BY price ORDER BY price DESC LIMIT 10").bind(itemId),
    db.prepare("SELECT price, SUM(qty_remaining) AS qty, COUNT(*) AS orders FROM exchange_orders WHERE item_id = ? AND side = 'sell' AND status = 'open' GROUP BY price ORDER BY price ASC LIMIT 10").bind(itemId),
    db.prepare('SELECT day, open, high, low, close, volume FROM price_history WHERE item_id = ? ORDER BY day DESC LIMIT 30').bind(itemId),
    db.prepare("SELECT id, side, price, qty, qty_remaining, created_at FROM exchange_orders WHERE user_id = ? AND item_id = ? AND status = 'open' ORDER BY id DESC").bind(c.var.user?.id ?? 0, itemId),
  ]);
  return c.json({ itemId, value: getItem(itemId)!.value, bids: bids!.results, asks: asks!.results, history: (hist!.results as unknown[]).reverse(), mine: mine!.results });
});

interface OrderRow {
  id: number;
  user_id: number;
  side: 'buy' | 'sell';
  price: number;
  qty_remaining: number;
}

exchange.post('/orders', async (c) => {
  requireActive(c);
  requireFlag(c, 'exchange');
  rateLimit(`exch:${c.var.user!.id}`, 20, c.var.now);
  const body = await parseBody(c, z.object({ itemId: z.string().regex(/^[a-z0-9_]{2,40}$/), side: z.enum(['buy', 'sell']), price: z.number().int().min(1).max(1_000_000), qty: z.number().int().min(1).max(10_000) }));
  if (!exchangeable(body.itemId)) return fail(ErrorCode.BAD_REQUEST, 'Not an exchange commodity');
  if (!priceBandOk(body.itemId, body.price, c.var.cfg.marketPriceBand)) fail(ErrorCode.VALIDATION, 'Price outside the allowed band');
  const db = c.var.db;
  const now = c.var.now;
  const p = await loadPlayer(c);
  const open = await db.prepare("SELECT COUNT(*) AS n FROM exchange_orders WHERE user_id = ? AND status = 'open'").bind(p.user.id).first<{ n: number }>();
  if ((open?.n ?? 0) >= 20) fail(ErrorCode.LIMIT_REACHED, 'Up to 20 open orders');
  const makers = (
    await db
      .prepare(
        body.side === 'buy'
          ? "SELECT id, user_id, side, price, qty_remaining FROM exchange_orders WHERE item_id = ? AND side = 'sell' AND status = 'open' AND price <= ? AND user_id <> ? ORDER BY price ASC, id ASC LIMIT ?"
          : "SELECT id, user_id, side, price, qty_remaining FROM exchange_orders WHERE item_id = ? AND side = 'buy' AND status = 'open' AND price >= ? AND user_id <> ? ORDER BY price DESC, id ASC LIMIT ?",
      )
      .bind(body.itemId, body.price, p.user.id, MAX_FILLS)
      .all<OrderRow>()
  ).results;
  const me = { type: 'user' as const, id: p.user.id };
  const key = idempotencyKey(c, 'exch');
  const tx = new Tx(db, now);
  let left = body.qty;
  let spent = 0;
  let lastPrice = 0;
  let volume = 0;
  if (body.side === 'sell') tx.removeItem(me, body.itemId, body.qty);
  for (const m of makers) {
    if (left <= 0) break;
    const f = Math.min(left, m.qty_remaining);
    const gross = f * m.price;
    const fee = feeBp(gross, EXCHANGE_FEE_BP);
    tx.sql("UPDATE exchange_orders SET qty_remaining = qty_remaining - ?, status = CASE WHEN qty_remaining - ? = 0 THEN 'filled' ELSE status END WHERE id = ? AND status = 'open' AND qty_remaining >= ?", f, f, m.id, f).assertChanged();
    if (body.side === 'buy') {
      // Taker pays maker (seller) directly at the maker price; fee comes out of the seller proceeds.
      tx.transfer({ from: userWallet(p.user.id), to: userWallet(m.user_id), amount: gross - fee, type: 'exchange_trade', key: `${key}:${m.id}`, group: key, initiator: p.user.id, memo: body.itemId });
      tx.transfer({ from: userWallet(p.user.id), to: SINK, amount: fee, type: 'exchange_fee', key: `${key}:${m.id}:fee`, group: key });
      tx.addItem(me, body.itemId, f, 'earned');
      spent += gross;
    } else {
      // Maker (buyer) reserved PC in escrow at its price.
      tx.transfer({ from: ESCROW, to: userWallet(p.user.id), amount: gross - fee, type: 'exchange_trade', key: `${key}:${m.id}`, group: key, initiator: p.user.id, memo: body.itemId });
      tx.transfer({ from: ESCROW, to: SINK, amount: fee, type: 'exchange_fee', key: `${key}:${m.id}:fee`, group: key });
      tx.addItem({ type: 'user', id: m.user_id }, body.itemId, f, 'earned');
    }
    propagateTaint(tx, body.side === 'buy' ? p.user.id : m.user_id, body.side === 'buy' ? m.user_id : p.user.id);
    tx.notify(m.user_id, 'exchange_filled', { itemId: body.itemId, qty: f, price: m.price, side: m.side });
    left -= f;
    lastPrice = m.price;
    volume += f;
  }
  if (body.side === 'buy') {
    const need = spent + left * body.price;
    if ((await walletBalance(db, userWallet(p.user.id))) < need) fail(ErrorCode.INSUFFICIENT_FUNDS, 'Not enough PC');
    if (left > 0) tx.transfer({ from: userWallet(p.user.id), to: ESCROW, amount: left * body.price, type: 'exchange_reserve', key: `${key}:reserve`, group: key, initiator: p.user.id });
  }
  tx.sql(
    'INSERT INTO exchange_orders (user_id, item_id, side, price, qty, qty_remaining, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    p.user.id, body.itemId, body.side, body.price, body.qty, left, left === 0 ? 'filled' : 'open', now,
  );
  if (volume > 0) priceHistory(tx, body.itemId, lastPrice, volume);
  await tx.commit({ onAssert: ErrorCode.CONFLICT, message: 'Order book changed or not enough items — try again' });
  return c.json({ filled: body.qty - left, remaining: left }, 201);
});

exchange.delete('/orders/:id', async (c) => {
  requireActive(c);
  const id = intParam(c, 'id');
  const u = requireUser(c);
  const db = c.var.db;
  const o = assertFound(await db.prepare('SELECT * FROM exchange_orders WHERE id = ? AND user_id = ?').bind(id, u.id).first<OrderRow & { item_id: string; status: string }>(), 'order');
  if (o.status !== 'open') fail(ErrorCode.INVALID_STATE, 'Order is not open');
  const tx = new Tx(db, c.var.now);
  tx.sql("UPDATE exchange_orders SET status = 'cancelled', qty_remaining = 0 WHERE id = ? AND status = 'open' AND qty_remaining = ?", id, o.qty_remaining).assertChanged();
  if (o.side === 'sell') tx.addItem({ type: 'user', id: u.id }, o.item_id, o.qty_remaining, 'earned');
  else tx.transfer({ from: ESCROW, to: userWallet(u.id), amount: o.qty_remaining * o.price, type: 'exchange_release', key: `exch_cancel:${id}` });
  await tx.commit();
  return c.json({ ok: true });
});

// ======================= Direct trades =======================

export const trades = new Hono<AppEnv>();

interface TradeRow {
  id: number;
  from_user: number;
  to_user: number;
  status: string;
  revision: number;
  pc_from: number;
  pc_to: number;
  from_confirmed: number;
  to_confirmed: number;
  created_at: number;
  updated_at: number;
  expires_at: number;
}

async function tradeDTO(db: Db, t: TradeRow, viewer: number): Promise<TradeDTO> {
  const [items, names] = await db.batch([
    db.prepare('SELECT side, item_id, qty FROM trade_offer_items WHERE offer_id = ?').bind(t.id),
    db.prepare('SELECT user_id, name, public_id FROM player_profiles WHERE user_id IN (?, ?)').bind(t.from_user, t.to_user),
  ]);
  const it = items!.results as { side: string; item_id: string; qty: number }[];
  const nm = new Map((names!.results as { user_id: number; name: string; public_id: string }[]).map((r) => [r.user_id, r]));
  const side = (s: 'from' | 'to') => ({
    publicId: nm.get(s === 'from' ? t.from_user : t.to_user)?.public_id ?? '',
    name: nm.get(s === 'from' ? t.from_user : t.to_user)?.name ?? '?',
    confirmed: (s === 'from' ? t.from_confirmed : t.to_confirmed) === 1,
    items: it.filter((i) => i.side === s).map((i) => ({ itemId: i.item_id, qty: i.qty })),
    pc: s === 'from' ? t.pc_from : t.pc_to,
  });
  return { id: t.id, status: t.status, revision: t.revision, from: side('from'), to: side('to'), mine: viewer === t.from_user ? 'from' : 'to', createdAt: t.created_at, updatedAt: t.updated_at, expiresAt: t.expires_at };
}

function validateTradeItems(items: { itemId: string; qty: number }[]) {
  const seen = new Set<string>();
  for (const i of items) {
    if (!getItem(i.itemId)?.tradable) fail(ErrorCode.BAD_REQUEST, `${i.itemId} cannot be traded`);
    if (seen.has(i.itemId)) fail(ErrorCode.BAD_REQUEST, 'Duplicate item');
    seen.add(i.itemId);
  }
}

trades.get('/', async (c) => {
  const u = requireUser(c);
  const rows = await c.var.db.prepare("SELECT * FROM trade_offers WHERE (from_user = ? OR to_user = ?) AND (status = 'open' OR updated_at > ?) ORDER BY updated_at DESC LIMIT 30").bind(u.id, u.id, c.var.now - 7 * 86400_000).all<TradeRow>();
  const out = [];
  for (const r of rows.results) out.push(await tradeDTO(c.var.db, r, u.id));
  return c.json({ items: out });
});

trades.post('/', async (c) => {
  requireActive(c);
  rateLimit(`trade:${c.var.user!.id}`, 15, c.var.now);
  const body = await parseBody(c, CreateTradeSchema);
  validateTradeItems(body.items);
  const db = c.var.db;
  const p = await loadPlayer(c);
  const to = assertFound(await profileByPublicId(db, body.toPlayer), 'player');
  if (to.user_id === p.user.id) fail(ErrorCode.BAD_REQUEST, 'Cannot trade with yourself');
  if (await isBlocked(db, p.user.id, to.user_id)) fail(ErrorCode.FORBIDDEN, 'Interaction blocked');
  const open = await db.prepare("SELECT COUNT(*) AS n FROM trade_offers WHERE from_user = ? AND status = 'open'").bind(p.user.id).first<{ n: number }>();
  if ((open?.n ?? 0) >= 10) fail(ErrorCode.LIMIT_REACHED, 'Up to 10 open trade offers');
  const now = c.var.now;
  const tx = new Tx(db, now);
  tx.sql("INSERT INTO trade_offers (from_user, to_user, status, revision, pc_from, created_at, updated_at, expires_at) VALUES (?, ?, 'open', 0, ?, ?, ?, ?)", p.user.id, to.user_id, body.pc, now, now, now + 3 * 86400_000);
  const idSql = "(SELECT id FROM trade_offers WHERE from_user = ? ORDER BY id DESC LIMIT 1)";
  for (const i of body.items) tx.sql(`INSERT INTO trade_offer_items (offer_id, side, item_id, qty) VALUES (${idSql}, 'from', ?, ?)`, p.user.id, i.itemId, i.qty);
  tx.notify(to.user_id, 'trade_offer', { from: p.profile.name });
  await tx.commit();
  const t = await db.prepare('SELECT * FROM trade_offers WHERE from_user = ? ORDER BY id DESC LIMIT 1').bind(p.user.id).first<TradeRow>();
  return c.json({ trade: await tradeDTO(db, t!, p.user.id) }, 201);
});

async function loadTrade(c: Parameters<typeof intParam>[0]) {
  const u = requireUser(c);
  const t = assertFound(await c.var.db.prepare('SELECT * FROM trade_offers WHERE id = ?').bind(intParam(c, 'id')).first<TradeRow>(), 'trade');
  if (t.from_user !== u.id && t.to_user !== u.id) fail(ErrorCode.NOT_FOUND, 'trade not found');
  if (t.status === 'open' && t.expires_at <= c.var.now) {
    await c.var.db.prepare("UPDATE trade_offers SET status = 'expired' WHERE id = ? AND status = 'open'").bind(t.id).run();
    t.status = 'expired';
  }
  return { u, t, side: (t.from_user === u.id ? 'from' : 'to') as 'from' | 'to' };
}

/** Changing one's side bumps the revision and resets BOTH confirmations. */
trades.put('/:id', async (c) => {
  requireActive(c);
  const body = await parseBody(c, UpdateTradeSchema);
  validateTradeItems(body.items);
  const { u, t, side } = await loadTrade(c);
  if (t.status !== 'open') fail(ErrorCode.INVALID_STATE, 'Trade is closed');
  const tx = new Tx(c.var.db, c.var.now);
  tx.sql(`UPDATE trade_offers SET revision = revision + 1, from_confirmed = 0, to_confirmed = 0, ${side === 'from' ? 'pc_from' : 'pc_to'} = ?, updated_at = ? WHERE id = ? AND status = 'open' AND revision = ?`, body.pc, c.var.now, t.id, t.revision).assertChanged();
  tx.sql('DELETE FROM trade_offer_items WHERE offer_id = ? AND side = ?', t.id, side);
  for (const i of body.items) tx.sql('INSERT INTO trade_offer_items (offer_id, side, item_id, qty) VALUES (?, ?, ?, ?)', t.id, side, i.itemId, i.qty);
  tx.notify(side === 'from' ? t.to_user : t.from_user, 'trade_updated', { tradeId: t.id });
  await tx.commit({ onAssert: ErrorCode.CONFLICT, message: 'The trade changed, reload it' });
  const nt = await c.var.db.prepare('SELECT * FROM trade_offers WHERE id = ?').bind(t.id).first<TradeRow>();
  return c.json({ trade: await tradeDTO(c.var.db, nt!, u.id) });
});

/**
 * Confirms the current revision. When both sides have confirmed the same revision, the swap executes
 * atomically in the same batch: every swap statement is conditioned on "both confirmed & open".
 */
trades.post('/:id/confirm', async (c) => {
  requireActive(c);
  const { revision } = await parseBody(c, ConfirmTradeSchema);
  const { u, t, side } = await loadTrade(c);
  if (t.status !== 'open') fail(ErrorCode.INVALID_STATE, 'Trade is closed');
  if (t.revision !== revision) fail(ErrorCode.CONFLICT, 'The offer changed — review it again');
  const db = c.var.db;
  const items = (await db.prepare('SELECT side, item_id, qty FROM trade_offer_items WHERE offer_id = ?').bind(t.id).all<{ side: 'from' | 'to'; item_id: string; qty: number }>()).results;
  const now = c.var.now;
  const both: Cond = { sql: "EXISTS (SELECT 1 FROM trade_offers WHERE id = ? AND status = 'open' AND revision = ? AND from_confirmed = 1 AND to_confirmed = 1)", params: [t.id, revision] };
  const tx = new Tx(db, now);
  tx.sql(`UPDATE trade_offers SET ${side}_confirmed = 1, updated_at = ? WHERE id = ? AND status = 'open' AND revision = ?`, now, t.id, revision).assertChanged();
  const A = { type: 'user' as const, id: t.from_user };
  const B = { type: 'user' as const, id: t.to_user };
  for (const i of items) {
    const [src, dst] = i.side === 'from' ? [A, B] : [B, A];
    tx.moveItem(src, dst, i.item_id, i.qty, both);
  }
  if (t.pc_from > 0) tx.transfer({ from: userWallet(t.from_user), to: userWallet(t.to_user), amount: t.pc_from, type: 'trade', key: `trade:${t.id}:${revision}:from`, ref: ['trade', t.id], when: both });
  if (t.pc_to > 0) tx.transfer({ from: userWallet(t.to_user), to: userWallet(t.from_user), amount: t.pc_to, type: 'trade', key: `trade:${t.id}:${revision}:to`, ref: ['trade', t.id], when: both });
  tx.sql(
    `UPDATE player_profiles SET tainted_period = ? WHERE user_id IN (?, ?) AND ${both.sql} AND EXISTS (SELECT 1 FROM player_profiles WHERE user_id IN (?, ?) AND tainted_period = ?)`,
    new Date(now).toISOString().slice(0, 7), t.from_user, t.to_user, ...both.params, t.from_user, t.to_user, new Date(now).toISOString().slice(0, 7),
  );
  tx.sql(`INSERT INTO notifications (user_id, kind, payload, created_at) SELECT ?, 'trade_completed', ?, ? WHERE ${both.sql}`, side === 'from' ? t.to_user : t.from_user, JSON.stringify({ tradeId: t.id }), now, ...both.params);
  tx.sql(`UPDATE trade_offers SET status = 'completed', updated_at = ? WHERE id = ? AND ${both.sql}`, now, t.id, ...both.params);
  await tx.commit({ onAssert: ErrorCode.INSUFFICIENT_ITEMS, onCheck: ErrorCode.INSUFFICIENT_FUNDS, message: 'Trade cannot complete: a side lacks the offered items or PC' });
  const nt = await db.prepare('SELECT * FROM trade_offers WHERE id = ?').bind(t.id).first<TradeRow>();
  if (nt!.status !== 'completed') await db.prepare("INSERT INTO notifications (user_id, kind, payload, created_at) VALUES (?, 'trade_confirmed', ?, ?)").bind(side === 'from' ? t.to_user : t.from_user, JSON.stringify({ tradeId: t.id }), now).run();
  return c.json({ trade: await tradeDTO(db, nt!, u.id) });
});

trades.post('/:id/cancel', async (c) => {
  const { t, side } = await loadTrade(c);
  if (t.status !== 'open') fail(ErrorCode.INVALID_STATE, 'Trade is closed');
  const tx = new Tx(c.var.db, c.var.now);
  tx.sql("UPDATE trade_offers SET status = ?, updated_at = ? WHERE id = ? AND status = 'open'", side === 'from' ? 'cancelled' : 'declined', c.var.now, t.id).assertChanged();
  tx.notify(side === 'from' ? t.to_user : t.from_user, 'trade_cancelled', { tradeId: t.id });
  await tx.commit();
  return c.json({ ok: true });
});
