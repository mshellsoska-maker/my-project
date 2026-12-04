import { Hono } from 'hono';
import { ErrorCode, ShopOrderSchema } from '@parallel/shared';
import { isProduction, type AppEnv } from '../env';
import { parseBody, rateLimit, requireActive, requireFlag, requireUser } from '../lib/context';
import { assertFound, fail } from '../lib/errors';
import { randomToken } from '../lib/auth';
import { json } from '../lib/game';
import { tg } from '../lib/telegram';
import { fulfilPayment } from '../services/payments';

/** Premium store (Telegram Stars). Disabled unless the `monetization` flag is on. */
export const premium = new Hono<AppEnv>();

premium.get('/products', async (c) => {
  const rows = await c.var.db.prepare('SELECT id, category, price_stars, contents, limits, refundable FROM shop_products WHERE active = 1 ORDER BY sort').all<{ contents: string; limits: string }>();
  return c.json({ enabled: c.var.flags.monetization, dailyCap: c.var.cfg.starsDailyCap, items: rows.results.map((r) => ({ ...r, contents: json(r.contents, {}), limits: json(r.limits, {}) })) });
});

premium.get('/orders', async (c) => {
  const u = requireUser(c);
  const rows = await c.var.db.prepare("SELECT id, product_id, price_stars, status, created_at, fulfilled_at FROM shop_orders WHERE user_id = ? AND status <> 'created' ORDER BY created_at DESC LIMIT 50").bind(u.id).all();
  return c.json({ items: rows.results });
});

premium.post('/orders', async (c) => {
  requireActive(c);
  requireFlag(c, 'monetization');
  const u = requireUser(c);
  rateLimit(`order:${u.id}`, 10, c.var.now);
  const { productId } = await parseBody(c, ShopOrderSchema);
  const db = c.var.db;
  const p = assertFound(await db.prepare('SELECT id, category, price_stars, limits FROM shop_products WHERE id = ? AND active = 1').bind(productId).first<{ id: string; category: string; price_stars: number; limits: string }>(), 'product');
  // Spending protection: at most `starsDailyCap` Stars per rolling 24 hours (paid, plus invoices opened in the
  // last 15 minutes that may still be paid).
  const spent = await db
    .prepare("SELECT COALESCE(SUM(price_stars), 0) AS s FROM shop_orders WHERE user_id = ? AND ((status = 'fulfilled' AND created_at > ?) OR (status = 'created' AND created_at > ?))")
    .bind(u.id, c.var.now - 86400_000, c.var.now - 15 * 60_000)
    .first<{ s: number }>();
  if ((spent?.s ?? 0) + p.price_stars > c.var.cfg.starsDailyCap) fail(ErrorCode.LIMIT_REACHED, `Daily limit of ${c.var.cfg.starsDailyCap} Stars reached`);
  const lim = json<{ perUser?: number }>(p.limits, {});
  if (lim.perUser) {
    const n = await db.prepare("SELECT COUNT(*) AS n FROM shop_orders WHERE user_id = ? AND product_id = ? AND status = 'fulfilled'").bind(u.id, p.id).first<{ n: number }>();
    if ((n?.n ?? 0) >= lim.perUser) fail(ErrorCode.LIMIT_REACHED, 'Purchase limit reached for this product');
  }
  const orderId = `o_${randomToken(12)}`;
  await db.prepare("INSERT INTO shop_orders (id, user_id, product_id, price_stars, status, created_at) VALUES (?, ?, ?, ?, 'created', ?)").bind(orderId, u.id, p.id, p.price_stars, c.var.now).run();
  const r = await tg<string>(c.env, 'createInvoiceLink', {
    title: `PARALLEL — ${p.id.replace(/_/g, ' ')}`.slice(0, 32),
    description: 'Virtual in-game goods for PARALLEL. Digital content, delivered instantly.',
    payload: orderId,
    currency: 'XTR',
    prices: [{ label: p.id, amount: p.price_stars }],
  });
  if (!r.ok || !r.result) {
    await db.prepare("UPDATE shop_orders SET status = 'failed' WHERE id = ? AND status = 'created'").bind(orderId).run();
    fail(ErrorCode.INTERNAL, 'Payments are temporarily unavailable');
  }
  return c.json({ orderId, invoiceLink: r.result }, 201);
});

/** Local development only: completes an order without Telegram. Impossible in production. */
premium.post('/orders/:id/dev-complete', async (c) => {
  if (isProduction(c.env) || c.env.DEV_AUTH !== '1') fail(ErrorCode.FORBIDDEN, 'Disabled');
  const u = requireUser(c);
  const o = assertFound(await c.var.db.prepare('SELECT id, price_stars FROM shop_orders WHERE id = ? AND user_id = ?').bind(c.req.param('id'), u.id).first<{ id: string; price_stars: number }>(), 'order');
  const r = await fulfilPayment(c.var.db, c.var.now, -Math.floor(Math.random() * 1e9), Number(u.telegram_id), {
    currency: 'XTR',
    total_amount: o.price_stars,
    invoice_payload: o.id,
    telegram_payment_charge_id: `dev_${o.id}`,
  });
  return c.json({ result: r });
});
