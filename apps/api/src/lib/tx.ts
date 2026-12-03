/**
 * Atomic transaction builder over D1 `batch()` (a batch is one SQL transaction).
 *
 * D1 has no interactive transactions, so a mutation is planned from prior reads and committed as
 * a list of statements. Correctness under concurrency comes from in-batch guards:
 *  - CHECK constraints (wallet balance ≥ 0, inventory qty ≥ 0, contributions ≤ required),
 *  - UNIQUE keys (idempotency keys, partial unique indexes),
 *  - `assert_v` inserts that raise PARALLEL_ASSERT when a condition no longer holds.
 * Any failure rolls back the whole batch.
 */
import { classifyDbError, type Db, type DbStatement } from '@parallel/database';
import { ErrorCode, type ErrorCodeT } from '@parallel/shared';
import { ApiError } from './errors';

export type OwnerType = 'user' | 'org' | 'city' | 'system';
export interface WalletRef {
  type: OwnerType;
  id: number;
  kind?: string;
}
export const MINT: WalletRef = { type: 'system', id: 0, kind: 'mint' };
export const SINK: WalletRef = { type: 'system', id: 0, kind: 'sink' };
export const ESCROW: WalletRef = { type: 'system', id: 0, kind: 'escrow' };

export interface Cond {
  sql: string;
  params: unknown[];
}

export interface ItemOwner {
  type: 'user' | 'org' | 'system';
  id: number;
}

export type Provenance = 'earned' | 'purchased' | 'reward' | 'system' | 'mixed';

export interface TransferOpts {
  from: WalletRef;
  to: WalletRef;
  amount: number;
  type: string;
  key: string;
  group?: string;
  initiator?: number | null;
  ref?: [string, string | number];
  memo?: string | null;
  provenance?: Provenance;
  when?: Cond;
}

const walletWhere = 'owner_type = ? AND owner_id = ? AND kind = ?';
const wparams = (w: WalletRef) => [w.type, w.id, w.kind ?? 'main'];

export class Tx {
  readonly stmts: DbStatement[] = [];
  constructor(
    readonly db: Db,
    readonly now: number,
  ) {}

  sql(sql: string, ...params: unknown[]): this {
    this.stmts.push(this.db.prepare(sql).bind(...params));
    return this;
  }

  /** Abort the batch unless `cond` (a scalar SQL expression) evaluates to 1. */
  assert(cond: string, ...params: unknown[]): this {
    return this.sql(`INSERT INTO assert_v (ok) SELECT (${cond})`, ...params);
  }

  /** Abort unless the previous INSERT/UPDATE/DELETE changed at least one row. */
  assertChanged(): this {
    return this.sql('INSERT INTO assert_v (ok) SELECT changes() > 0');
  }

  /** Moves money between wallets as one balanced ledger transaction. */
  transfer(o: TransferOpts): this {
    if (!Number.isInteger(o.amount) || o.amount < 0) throw new Error(`invalid amount ${o.amount}`);
    if (o.amount === 0) return this;
    const w = o.when ? ` AND (${o.when.sql})` : '';
    const wp = o.when?.params ?? [];
    this.sql(`UPDATE wallets SET balance = balance - ?, updated_at = ? WHERE ${walletWhere}${w}`, o.amount, this.now, ...wparams(o.from), ...wp);
    this.sql(`UPDATE wallets SET balance = balance + ?, updated_at = ? WHERE ${walletWhere}${w}`, o.amount, this.now, ...wparams(o.to), ...wp);
    this.sql(
      `INSERT INTO ledger_transactions (idempotency_key, group_key, type, amount, from_wallet, to_wallet, initiator_user_id, ref_type, ref_id, memo, provenance, created_at)
       SELECT ?, ?, ?, ?, (SELECT id FROM wallets WHERE ${walletWhere}), (SELECT id FROM wallets WHERE ${walletWhere}), ?, ?, ?, ?, ?, ?
       WHERE ${o.when ? o.when.sql : '1'}`,
      o.key,
      o.group ?? null,
      o.type,
      o.amount,
      ...wparams(o.from),
      ...wparams(o.to),
      o.initiator ?? null,
      o.ref?.[0] ?? null,
      o.ref ? String(o.ref[1]) : null,
      o.memo ?? null,
      o.provenance ?? 'earned',
      this.now,
      ...wp,
    );
    return this;
  }

  /** Adds items (upsert). Provenance merges to 'mixed' when stacking different origins. */
  addItem(owner: ItemOwner, itemId: string, qty: number, provenance: Provenance | { from: ItemOwner } = 'earned', when?: Cond): this {
    if (qty <= 0) return this;
    const provSql = typeof provenance === 'string' ? '?' : `COALESCE((SELECT provenance FROM inventory WHERE owner_type = ? AND owner_id = ? AND item_id = ?), 'earned')`;
    const provParams = typeof provenance === 'string' ? [provenance] : [provenance.from.type, provenance.from.id, itemId];
    this.sql(
      `INSERT INTO inventory (owner_type, owner_id, item_id, qty, provenance, updated_at)
       SELECT ?, ?, ?, ?, ${provSql}, ? WHERE ${when ? when.sql : '1'}
       ON CONFLICT (owner_type, owner_id, item_id) DO UPDATE SET qty = qty + excluded.qty,
         provenance = CASE WHEN inventory.qty = 0 OR inventory.provenance = excluded.provenance THEN excluded.provenance ELSE 'mixed' END,
         updated_at = excluded.updated_at`,
      owner.type,
      owner.id,
      itemId,
      qty,
      ...provParams,
      this.now,
      ...(when?.params ?? []),
    );
    return this;
  }

  /** Removes items; aborts (assert) if the owner does not hold enough. */
  removeItem(owner: ItemOwner, itemId: string, qty: number, when?: Cond): this {
    if (qty <= 0) return this;
    const have = `COALESCE((SELECT qty FROM inventory WHERE owner_type = ? AND owner_id = ? AND item_id = ?), 0) >= ?`;
    if (when) this.assert(`CASE WHEN (${when.sql}) THEN ${have} ELSE 1 END`, ...when.params, owner.type, owner.id, itemId, qty);
    else this.assert(have, owner.type, owner.id, itemId, qty);
    this.sql(
      `UPDATE inventory SET qty = qty - ?, updated_at = ? WHERE owner_type = ? AND owner_id = ? AND item_id = ?${when ? ` AND (${when.sql})` : ''}`,
      qty,
      this.now,
      owner.type,
      owner.id,
      itemId,
      ...(when?.params ?? []),
    );
    return this;
  }

  /** Moves items between owners preserving provenance (optionally forcing a provenance). */
  moveItem(from: ItemOwner, to: ItemOwner, itemId: string, qty: number, when?: Cond): this {
    this.addItem(to, itemId, qty, { from }, when);
    return this.removeItem(from, itemId, qty, when);
  }

  /** Daily counter upsert (caps, diminishing returns). */
  bump(userId: number, day: string, action: string, n = 1): this {
    return this.sql(
      `INSERT INTO action_counters (user_id, day, action, count) VALUES (?, ?, ?, ?)
       ON CONFLICT (user_id, day, action) DO UPDATE SET count = count + excluded.count`,
      userId,
      day,
      action,
      n,
    );
  }

  notify(userId: number, kind: string, payload: Record<string, unknown> = {}): this {
    return this.sql('INSERT INTO notifications (user_id, kind, payload, created_at) VALUES (?, ?, ?, ?)', userId, kind, JSON.stringify(payload), this.now);
  }

  audit(actor: number | null, action: string, targetType: string | null, targetId: string | number | null, details: unknown = {}): this {
    return this.sql(
      'INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, details, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      actor,
      action,
      targetType,
      targetId === null ? null : String(targetId),
      JSON.stringify(details),
      this.now,
    );
  }

  /** Bumps the world version and records a chunk change for delta sync. */
  worldChange(cx: number, cy: number, kind: string, ref: string | number | null = null): this {
    this.sql("INSERT OR IGNORE INTO world_chunks (cx, cy, status, version) VALUES (?, ?, 'wild', 0)", cx, cy);
    this.sql('UPDATE world_chunks SET version = version + 1 WHERE cx = ? AND cy = ?', cx, cy);
    this.sql('UPDATE world_state SET version = version + 1 WHERE id = 1');
    return this.sql(
      'INSERT INTO chunk_changes (world_version, cx, cy, kind, ref, created_at) SELECT version, ?, ?, ?, ?, ? FROM world_state WHERE id = 1',
      cx,
      cy,
      kind,
      ref === null ? null : String(ref),
      this.now,
    );
  }

  get size() {
    return this.stmts.length;
  }

  /**
   * Commits atomically. Constraint failures map to API errors:
   * check → `onCheck` (default insufficient funds), assert → `onAssert` (default conflict),
   * unique → `onUnique` (default conflict).
   */
  async commit(map: { onCheck?: ErrorCodeT; onAssert?: ErrorCodeT; onUnique?: ErrorCodeT; message?: string } = {}) {
    if (this.stmts.length === 0) return [];
    try {
      return await this.db.batch(this.stmts);
    } catch (e) {
      const kind = classifyDbError(e);
      if (kind === 'check') throw new ApiError(map.onCheck ?? ErrorCode.INSUFFICIENT_FUNDS, map.message ?? 'Not enough resources');
      if (kind === 'assert') throw new ApiError(map.onAssert ?? ErrorCode.CONFLICT, map.message ?? 'State changed, please retry');
      if (kind === 'unique') throw new ApiError(map.onUnique ?? ErrorCode.CONFLICT, map.message ?? 'Already processed');
      throw e;
    }
  }
}
