/** Telegram Stars payments: fulfilment is driven ONLY by Telegram's successful_payment update. */
import type { Db } from '@parallel/database';
import { periodFor, type BoostKind, type ProductContents } from '@parallel/shared';
import { json, userWallet } from '../lib/game';
import { MINT, Tx } from '../lib/tx';

export type { ProductContents };

export interface SuccessfulPayment {
  currency: string;
  total_amount: number;
  invoice_payload: string;
  telegram_payment_charge_id: string;
  provider_payment_charge_id?: string;
}

/**
 * Records and fulfils a payment atomically. Idempotent on update_id, telegram charge id and order status.
 * Returns 'fulfilled' | 'duplicate' | 'rejected'.
 */
export async function fulfilPayment(db: Db, now: number, updateId: number, telegramUserId: number, sp: SuccessfulPayment): Promise<'fulfilled' | 'duplicate' | 'rejected'> {
  const order = await db
    .prepare('SELECT o.id, o.user_id, o.product_id, o.price_stars, o.status, p.contents, u.telegram_id FROM shop_orders o JOIN shop_products p ON p.id = o.product_id JOIN users u ON u.id = o.user_id WHERE o.id = ?')
    .bind(sp.invoice_payload)
    .first<{ id: string; user_id: number; product_id: string; price_stars: number; status: string; contents: string; telegram_id: string }>();
  const ev = db.prepare('INSERT OR IGNORE INTO payment_events (update_id, kind, payload, created_at) VALUES (?, ?, ?, ?)');
  if (!order || order.telegram_id !== String(telegramUserId) || sp.currency !== 'XTR' || sp.total_amount !== order.price_stars) {
    await ev.bind(updateId, 'payment_mismatch', JSON.stringify({ payload: sp.invoice_payload, amount: sp.total_amount, charge: sp.telegram_payment_charge_id }), now).run();
    return 'rejected';
  }
  if (order.status !== 'created') return 'duplicate';
  const c = json<ProductContents>(order.contents, {});
  const uid = order.user_id;
  const tx = new Tx(db, now);
  tx.sql('INSERT INTO payment_events (update_id, kind, payload, created_at) VALUES (?, ?, ?, ?)', updateId, 'successful_payment', JSON.stringify({ order: order.id, amount: sp.total_amount, charge: sp.telegram_payment_charge_id }), now);
  tx.sql("UPDATE shop_orders SET status = 'fulfilled', paid_at = ?, fulfilled_at = ? WHERE id = ? AND status = 'created'", now, now, order.id).assertChanged();
  tx.sql('INSERT INTO payments (order_id, user_id, telegram_charge_id, provider_charge_id, amount, currency, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', order.id, uid, sp.telegram_payment_charge_id, sp.provider_payment_charge_id ?? null, sp.total_amount, sp.currency, now);
  if (c.pc) tx.transfer({ from: MINT, to: userWallet(uid), amount: c.pc, type: 'purchase', key: `order:${order.id}`, provenance: 'purchased', ref: ['order', order.id] });
  for (const [itemId, qty] of Object.entries(c.items ?? {})) tx.addItem({ type: 'user', id: uid }, itemId, qty, 'purchased');
  if (c.vipDays) {
    // VIP never auto-renews; a new purchase extends from max(now, current end).
    tx.sql('UPDATE player_profiles SET vip_until = MAX(COALESCE(vip_until, 0), ?) + ? WHERE user_id = ?', now, c.vipDays * 86400_000, uid);
    tx.sql("INSERT INTO premium_entitlements (user_id, kind, starts_at, ends_at, source_order_id, created_at) SELECT ?, 'vip', ?, vip_until, ?, ? FROM player_profiles WHERE user_id = ?", uid, now, order.id, now, uid);
  }
  for (const [kind, hours] of Object.entries(c.boosts ?? {}) as [BoostKind, number][]) {
    // Boosts stack by extending the end time from max(now, current end).
    const path = `$.${kind}`;
    tx.sql(
      'UPDATE player_profiles SET boosts = json_set(boosts, ?, MAX(COALESCE(json_extract(boosts, ?), 0), ?) + ?) WHERE user_id = ?',
      path, path, now, hours * 3600_000, uid,
    );
    tx.sql(
      'INSERT INTO premium_entitlements (user_id, kind, starts_at, ends_at, source_order_id, created_at) SELECT ?, ?, ?, json_extract(boosts, ?), ?, ? FROM player_profiles WHERE user_id = ?',
      uid, `boost_${kind}`, now, path, order.id, now, uid,
    );
  }
  if (c.founder) {
    tx.sql('UPDATE player_profiles SET founder_credits = founder_credits + ? WHERE user_id = ?', c.founder, uid);
    tx.sql("INSERT INTO premium_entitlements (user_id, kind, starts_at, source_order_id, created_at) VALUES (?, 'founder', ?, ?, ?)", uid, now, order.id, now);
  }
  if (c.supporter) {
    tx.sql('UPDATE player_profiles SET supporter = 1 WHERE user_id = ?', uid);
    tx.sql("INSERT INTO premium_entitlements (user_id, kind, starts_at, source_order_id, created_at) VALUES (?, 'supporter', ?, ?, ?)", uid, now, order.id, now);
  }
  // Any purchase removes the player from this month's F2P ranking (fairness, documented in ECONOMY.md).
  tx.sql('UPDATE player_profiles SET supporter = 1, tainted_period = ? WHERE user_id = ?', periodFor(now).id, uid);
  tx.notify(uid, 'purchase_complete', { productId: order.product_id });
  tx.audit(uid, 'payment.fulfilled', 'order', order.id, { stars: sp.total_amount });
  try {
    await tx.commit();
    return 'fulfilled';
  } catch {
    return 'duplicate';
  }
}

/** Reverses what can be reversed after a refund (PC up to the current balance, entitlements, items up to held qty). */
export async function revokeOrder(db: Db, now: number, orderId: string, adminId: number, reason: string) {
  const o = await db
    .prepare("SELECT o.id, o.user_id, p.contents, pay.id AS payment_id FROM shop_orders o JOIN shop_products p ON p.id = o.product_id JOIN payments pay ON pay.order_id = o.id WHERE o.id = ? AND o.status = 'fulfilled'")
    .bind(orderId)
    .first<{ id: string; user_id: number; contents: string; payment_id: number }>();
  if (!o) return false;
  const c = json<ProductContents>(o.contents, {});
  const bal = (await db.prepare("SELECT balance FROM wallets WHERE owner_type = 'user' AND owner_id = ? AND kind = 'main'").bind(o.user_id).first<{ balance: number }>())?.balance ?? 0;
  const tx = new Tx(db, now);
  tx.sql("UPDATE shop_orders SET status = 'refunded' WHERE id = ? AND status = 'fulfilled'", o.id).assertChanged();
  tx.sql("INSERT INTO refunds (payment_id, status, reason, admin_user_id, created_at, processed_at) VALUES (?, 'completed', ?, ?, ?, ?)", o.payment_id, reason, adminId, now, now);
  const back = Math.min(bal, c.pc ?? 0);
  if (back > 0) tx.transfer({ from: userWallet(o.user_id), to: { type: 'system', id: 0, kind: 'sink' }, amount: back, type: 'refund_clawback', key: `refund:${o.id}` });
  for (const [itemId, qty] of Object.entries(c.items ?? {}))
    tx.sql("UPDATE inventory SET qty = MAX(0, qty - ?), updated_at = ? WHERE owner_type = 'user' AND owner_id = ? AND item_id = ?", qty, now, o.user_id, itemId);
  tx.sql('UPDATE premium_entitlements SET revoked_at = ? WHERE source_order_id = ? AND revoked_at IS NULL', now, o.id);
  if (c.vipDays) tx.sql('UPDATE player_profiles SET vip_until = CASE WHEN vip_until - ? < ? THEN NULL ELSE vip_until - ? END WHERE user_id = ?', c.vipDays * 86400_000, now, c.vipDays * 86400_000, o.user_id);
  for (const [kind, hours] of Object.entries(c.boosts ?? {}) as [BoostKind, number][])
    tx.sql('UPDATE player_profiles SET boosts = json_set(boosts, ?, MAX(0, COALESCE(json_extract(boosts, ?), 0) - ?)) WHERE user_id = ?', `$.${kind}`, `$.${kind}`, hours * 3600_000, o.user_id);
  // An unused founder credit is taken back; an organization already founded with it stays (its capital is
  // clawed back only as far as the treasury allows, by the admin, case by case).
  if (c.founder) tx.sql('UPDATE player_profiles SET founder_credits = MAX(0, founder_credits - ?) WHERE user_id = ?', c.founder, o.user_id);
  tx.audit(adminId, 'payment.refunded', 'order', o.id, { reason, clawedBackPc: back });
  await tx.commit();
  return true;
}
