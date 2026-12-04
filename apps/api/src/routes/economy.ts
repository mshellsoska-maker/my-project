import { Hono } from 'hono';
import { z } from 'zod';
import { generateMission, generateTask, missionScore, pickTemplate, scoreStep, scoreTask, solveStep } from '@parallel/game-engine';
import { businessShift, demandPermille, diminishingFactorPm, feeBp, npcContractsForDay, professionLevel, savingsInterest, shiftPay, shiftXp } from '@parallel/economy';
import {
  BUSINESS_RENOVATION_PM,
  BuySchema,
  ChooseProfessionSchema,
  CompleteShiftSchema,
  ContractDeliverSchema,
  ErrorCode,
  PROFESSIONS,
  SHOP_MAP,
  SavingsSchema,
  SellNpcSchema,
  ShiftStepSchema,
  StartShiftSchema,
  interiorFor,
  TransferSchema,
  UseItemSchema,
  getBuilding,
  getItem,
  getProfession,
  npcBuyPrice,
  shopPrice,
  utcDay,
  withBonus,
  type LedgerRowDTO,
  type ShiftTaskDTO,
  type TaskKind,
} from '@parallel/shared';
import type { AppEnv } from '../env';
import { energyNow, idempotencyKey, intParam, loadPlayer, parseBody, perksOf, rateLimit, requireActive, requireAt, requireUser } from '../lib/context';
import { assertFound, fail } from '../lib/errors';
import { awardPoints, cityWallet, counters, grantXp, isBlocked, json, profileByPublicId, propagateTaint, userWallet, walletBalance } from '../lib/game';
import { ESCROW, MINT, SINK, Tx } from '../lib/tx';
import { endShift, ensureTill, isEmployer, tillWallet } from '../services/business';
import { getBuildingRow } from '../lib/world';

// ======================= Jobs =======================

export const jobs = new Hono<AppEnv>();

interface ShiftRow {
  id: number;
  user_id: number;
  profession: string;
  building_id: number;
  task_kind: TaskKind;
  seed: number;
  difficulty: number;
  started_at: number;
  min_complete_at: number;
  expires_at: number;
  status: string;
  /** Employer's wage rate when the shift started (null at city-run workplaces) and wages held for it. */
  wage_pm: number | null;
  reserved: number;
  template: string | null;
  progress: string | null;
}

/** Professions that play multi-step missions, and the interior templates where they do. */
const MISSION_WORK: Record<string, string[]> = { seller: ['shop', 'market'] };
const missionOf = (s: ShiftRow) => generateMission(s.template!, s.seed, s.difficulty, s.building_id);
const progressOf = (s: ShiftRow): number[] => json<number[]>(s.progress, []);

function shiftDTO(s: ShiftRow): ShiftTaskDTO {
  if (s.template)
    return {
      shiftId: s.id,
      kind: s.task_kind,
      seed: s.seed,
      payload: null,
      template: s.template,
      mission: missionOf(s),
      progress: progressOf(s),
      minCompleteAt: s.min_complete_at,
      expiresAt: s.expires_at,
      profession: s.profession,
      buildingId: s.building_id,
    };
  return {
    shiftId: s.id,
    kind: s.task_kind,
    seed: s.seed,
    payload: generateTask(s.task_kind, s.seed, s.difficulty, getProfession(s.profession)?.theme),
    minCompleteAt: s.min_complete_at,
    expiresAt: s.expires_at,
    profession: s.profession,
    buildingId: s.building_id,
  };
}

jobs.get('/', async (c) => {
  const p = await loadPlayer(c);
  const db = c.var.db;
  // Nearest Job Center and the nearest places where the current profession can work, so the Work tab can take the
  // player straight there (squared distance from the character's position).
  const near = 'ORDER BY ((x - ?) * (x - ?) + (y - ?) * (y - ?)), id';
  const pos = [p.profile.pos_x, p.profile.pos_x, p.profile.pos_y, p.profile.pos_y];
  const wp = p.profile.profession ? (getProfession(p.profile.profession)?.workplaces ?? []) : [];
  const [profs, shift, jc, places] = await db.batch([
    db.prepare('SELECT profession, xp, shifts FROM player_professions WHERE user_id = ?').bind(p.user.id),
    db.prepare("SELECT * FROM job_shifts WHERE user_id = ? AND status = 'active'").bind(p.user.id),
    db.prepare(`SELECT id FROM buildings WHERE type = 'job_center' AND status = 'active' ${near} LIMIT 1`).bind(...pos),
    db
      .prepare(
        `SELECT b.id, b.type, b.name, b.owner_type, b.wage_pm,
           CASE b.owner_type WHEN 'user' THEN (SELECT name FROM player_profiles WHERE user_id = b.owner_id)
             WHEN 'org' THEN (SELECT name FROM organizations WHERE id = b.owner_id) END AS owner_name
         FROM buildings b WHERE b.type IN (${wp.map(() => '?').join(',') || "''"}) AND b.status = 'active' ${near} LIMIT 3`,
      )
      .bind(...wp, ...pos),
  ]);
  const map = new Map((profs!.results as { profession: string; xp: number; shifts: number }[]).map((r) => [r.profession, r]));
  let active = (shift!.results[0] as ShiftRow | undefined) ?? null;
  if (active && active.expires_at < c.var.now) {
    await endShift(db, c.var.now, active, 'expired');
    active = null;
  }
  const e = energyNow(c, p);
  return c.json({
    current: p.profile.profession,
    energy: e.energy,
    energyCost: c.var.cfg.shiftEnergyCost,
    professions: PROFESSIONS.map((d) => ({
      id: d.id,
      task: d.task,
      skill: d.skill,
      basePay: d.basePay,
      minLevel: d.minLevel,
      unlocked: p.profile.level >= d.minLevel,
      workplaces: d.workplaces,
      level: professionLevel(map.get(d.id)?.xp ?? 0),
      shifts: map.get(d.id)?.shifts ?? 0,
    })),
    activeShift: active ? shiftDTO(active) : null,
    jobCenterId: (jc!.results[0] as { id: number } | undefined)?.id ?? null,
    // At a player-owned business the owner sets the wage (permille of the standard city pay).
    workplaces: (places!.results as { id: number; type: string; name: string | null; owner_type: string; wage_pm: number; owner_name: string | null }[]).map((w) => {
      const employer = isEmployer({ owner_type: w.owner_type as never, type: w.type });
      return { id: w.id, type: w.type, name: w.name, owner: employer ? w.owner_name : null, wagePm: employer ? w.wage_pm : null };
    }),
    location: p.profile.location_building_id,
  });
});

jobs.post('/profession', async (c) => {
  requireActive(c);
  const { profession } = await parseBody(c, ChooseProfessionSchema);
  const def = getProfession(profession);
  if (!def) return fail(ErrorCode.BAD_REQUEST, 'Unknown profession');
  const p = await loadPlayer(c);
  const loc = p.profile.location_building_id ? await getBuildingRow(c.var.db, p.profile.location_building_id) : null;
  if (!loc || loc.type !== 'job_center' || p.trip) fail(ErrorCode.NOT_AT_LOCATION, 'Visit the Job Center to choose a profession');
  if (p.profile.level < def.minLevel) fail(ErrorCode.LEVEL_TOO_LOW, `Requires level ${def.minLevel}`);
  if (p.profile.profession === profession) return c.json({ profession });
  if (p.profile.profession_changed_at && c.var.now - p.profile.profession_changed_at < 3600_000) fail(ErrorCode.LIMIT_REACHED, 'You can change profession once per hour');
  const tx = new Tx(c.var.db, c.var.now);
  tx.sql('UPDATE player_profiles SET profession = ?, profession_changed_at = ?, onboarding_step = MAX(onboarding_step, 2), updated_at = ? WHERE user_id = ?', profession, c.var.now, c.var.now, p.user.id);
  tx.sql('INSERT OR IGNORE INTO player_professions (user_id, profession) VALUES (?, ?)', p.user.id, profession);
  await tx.commit();
  return c.json({ profession });
});

jobs.post('/shift/start', async (c) => {
  requireActive(c);
  rateLimit(`shift:${c.var.user!.id}`, 20, c.var.now);
  const { buildingId } = await parseBody(c, StartShiftSchema);
  const db = c.var.db;
  const now = c.var.now;
  const cfg = c.var.cfg;
  const p = await loadPlayer(c);
  if (!p.profile.profession) return fail(ErrorCode.INVALID_STATE, 'Choose a profession at the Job Center first');
  const def = getProfession(p.profile.profession)!;
  const b = assertFound(await getBuildingRow(db, buildingId), 'building');
  if (!def.workplaces.includes(b.type) || b.status !== 'active') fail(ErrorCode.BAD_REQUEST, 'You cannot work as this profession here');
  requireAt(p, buildingId);
  const e = energyNow(c, p);
  if (e.energy < cfg.shiftEnergyCost) fail(ErrorCode.INSUFFICIENT_ENERGY, 'Not enough energy — rest or eat something');
  const prof = await db.prepare('SELECT xp FROM player_professions WHERE user_id = ? AND profession = ?').bind(p.user.id, def.id).first<{ xp: number }>();
  const lvl = professionLevel(prof?.xp ?? 0);
  const difficulty = Math.min(5, 1 + Math.floor(lvl / 3));
  const seedArr = new Uint32Array(1);
  crypto.getRandomValues(seedArr);
  const seed = seedArr[0]! >>> 1;
  // Mission Variety Engine: missions at workplaces whose interior supports them, never one of the last three.
  let template: string | null = null;
  if (MISSION_WORK[def.id]?.includes(interiorFor(b.type)?.template ?? '')) {
    const recent = await db.prepare('SELECT template FROM job_shifts WHERE user_id = ? AND template IS NOT NULL ORDER BY id DESC LIMIT 6').bind(p.user.id).all<{ template: string }>();
    template = pickTemplate(seed, difficulty, recent.results.map((r) => r.template)).id;
  }
  // A player-owned business pays wages from its till: the full wage for a perfect shift is held until the end.
  const employer = isEmployer(b);
  const reserved = employer ? Math.floor((shiftPay(def.basePay, lvl, 1) * b.wage_pm) / 1000) : 0;
  if (employer && (await walletBalance(db, tillWallet(b.id))) < reserved) fail(ErrorCode.INSUFFICIENT_FUNDS, 'The owner cannot pay wages right now — try another workplace');
  const tx = new Tx(db, now);
  if (reserved > 0) {
    ensureTill(tx, b.id);
    tx.transfer({ from: tillWallet(b.id), to: ESCROW, amount: reserved, type: 'wage_hold', key: `wage_hold:${p.user.id}:${now}:${seed}`, initiator: p.user.id, ref: ['building', b.id] });
  }
  tx.sql(
    'UPDATE player_profiles SET energy = ?, energy_updated_at = ?, updated_at = ? WHERE user_id = ? AND energy = ? AND energy_updated_at = ?',
    e.energy - cfg.shiftEnergyCost, e.energy >= e.max ? now : e.updatedAt, now, p.user.id, p.profile.energy, p.profile.energy_updated_at,
  ).assertChanged();
  tx.sql(
    "INSERT INTO job_shifts (user_id, profession, building_id, task_kind, seed, difficulty, started_at, min_complete_at, expires_at, status, wage_pm, reserved, template, progress) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?)",
    p.user.id, def.id, buildingId, def.task, seed, difficulty, now, now + cfg.shiftMinSeconds * 1000, now + cfg.shiftMaxSeconds * 1000, employer ? b.wage_pm : null, reserved, template, template ? '[]' : null,
  );
  await tx.commit({ onUnique: ErrorCode.BUSY, onCheck: ErrorCode.INSUFFICIENT_FUNDS, message: 'You already have an active shift' });
  const s = await db.prepare("SELECT * FROM job_shifts WHERE user_id = ? AND status = 'active'").bind(p.user.id).first<ShiftRow>();
  return c.json({ shift: shiftDTO(s!) }, 201);
});

jobs.post('/shift/complete', async (c) => {
  requireActive(c);
  const { shiftId, answer } = await parseBody(c, CompleteShiftSchema);
  const db = c.var.db;
  const now = c.var.now;
  const cfg = c.var.cfg;
  const p = await loadPlayer(c);
  const s = assertFound(await db.prepare('SELECT * FROM job_shifts WHERE id = ? AND user_id = ?').bind(shiftId, p.user.id).first<ShiftRow>(), 'shift');
  if (s.status !== 'active') fail(ErrorCode.CONFLICT, 'This shift is already finished');
  if (now < s.min_complete_at) fail(ErrorCode.INVALID_STATE, 'Too early — finish the task first', { minCompleteAt: s.min_complete_at });
  if (now > s.expires_at) {
    await endShift(db, now, s, 'expired');
    fail(ErrorCode.INVALID_STATE, 'The shift has expired');
  }
  const def = getProfession(s.profession)!;
  let score: number;
  if (s.template) {
    // A mission is scored step by step (POST /shift/step); completion needs every step done.
    const steps = missionOf(s).steps.length;
    const done = progressOf(s);
    if (done.length < steps) fail(ErrorCode.INVALID_STATE, 'Finish every step of the mission first', { done: done.length, steps });
    score = missionScore(done.map((pm) => pm / 1000), steps);
  } else score = scoreTask(s.task_kind, generateTask(s.task_kind, s.seed, s.difficulty, def.theme), answer);
  const day = utcDay(now);
  const [prof, cnt] = await Promise.all([
    db.prepare('SELECT xp FROM player_professions WHERE user_id = ? AND profession = ?').bind(p.user.id, def.id).first<{ xp: number }>(),
    counters(db, p.user.id, day, ['shift', 'pts_shift']),
  ]);
  const lvl = professionLevel(prof?.xp ?? 0);
  // Paid perks (VIP, pay/XP boosts) raise pay and character XP; ranking points stay capped as before.
  const perks = perksOf(c, p);
  const base = shiftPay(def.basePay, lvl, score);
  let pay = withBonus(base, perks.payPct);
  // At a player-owned business customers pay into the till (minus city tax), the worker is paid the agreed rate
  // from the wages held at the start, and the rest of the hold returns to the till. Perk bonuses stay minted.
  let biz: { till: ReturnType<typeof tillWallet>; revenue: number; tax: number; wage: number; cityId: number | null } | null = null;
  if (s.wage_pm !== null) {
    const b = assertFound(await getBuildingRow(db, s.building_id), 'building');
    const [cityQ, renoQ] = await db.batch([
      db.prepare('SELECT id, tax_bp FROM cities WHERE id = ?').bind(b.city_id ?? 0),
      db.prepare('SELECT renovation FROM building_interiors WHERE building_id = ? AND unit = 0').bind(b.id),
    ]);
    const city = (cityQ!.results[0] as { id: number; tax_bp: number } | undefined) ?? null;
    // a renovated business earns more per shift
    const reno = (renoQ!.results[0] as { renovation: number } | undefined)?.renovation ?? 0;
    const m = businessShift({ pay: base, level: b.level, wagePm: s.wage_pm, taxBp: city?.tax_bp ?? 0, revenuePm: cfg.businessRevenuePm + BUSINESS_RENOVATION_PM * reno, perLevelPm: cfg.businessRevenuePerLevelPm });
    const wage = Math.min(m.wage, s.reserved);
    biz = { till: tillWallet(b.id), revenue: m.revenue, tax: city ? m.tax : 0, wage, cityId: city?.id ?? null };
    pay = wage + (pay - base);
  }
  const dimPm = diminishingFactorPm((cnt.shift ?? 0) + 1);
  const xp = withBonus(Math.floor((shiftXp(score) * dimPm) / 1000), perks.xpPct);
  const tx = new Tx(db, now);
  tx.sql(
    "UPDATE job_shifts SET status = 'completed', score_pm = ?, pay = ?, completed_at = ?, reserved = 0, revenue = ?, wage = ?, tax = ? WHERE id = ? AND status = 'active'",
    Math.round(score * 1000), pay, now, biz?.revenue ?? null, biz?.wage ?? null, biz?.tax ?? null, s.id,
  ).assertChanged();
  if (biz) {
    const ref: [string, number] = ['shift', s.id];
    ensureTill(tx, s.building_id);
    tx.transfer({ from: MINT, to: biz.till, amount: biz.revenue - biz.tax, type: 'business_revenue', key: `biz_rev:${s.id}`, ref, memo: def.id });
    if (biz.cityId && biz.tax > 0) tx.transfer({ from: MINT, to: cityWallet(biz.cityId), amount: biz.tax, type: 'city_tax', key: `biz_tax:${s.id}`, ref });
    tx.transfer({ from: ESCROW, to: userWallet(p.user.id), amount: biz.wage, type: 'shift_pay', key: `shift:${s.id}`, initiator: p.user.id, ref, memo: def.id });
    tx.transfer({ from: ESCROW, to: biz.till, amount: s.reserved - biz.wage, type: 'wage_release', key: `wage_release:${s.id}`, ref });
    tx.transfer({ from: MINT, to: userWallet(p.user.id), amount: pay - biz.wage, type: 'shift_bonus', key: `shift_bonus:${s.id}`, initiator: p.user.id, ref });
  } else tx.transfer({ from: MINT, to: userWallet(p.user.id), amount: pay, type: 'shift_pay', key: `shift:${s.id}`, initiator: p.user.id, ref: ['shift', s.id], memo: def.id });
  tx.bump(p.user.id, day, 'shift');
  tx.sql(
    'INSERT INTO player_professions (user_id, profession, xp, shifts) VALUES (?, ?, ?, 1) ON CONFLICT (user_id, profession) DO UPDATE SET xp = xp + excluded.xp, shifts = shifts + 1',
    p.user.id, def.id, Math.max(1, Math.round(score * 10)),
  );
  grantXp(tx, p, xp, def.skill);
  const points = score >= 0.5 ? awardPoints(tx, cfg, p, 'shift', cnt.pts_shift ?? 0, { profession: def.id }) : 0;
  tx.sql('UPDATE player_profiles SET onboarding_step = MAX(onboarding_step, 3) WHERE user_id = ?', p.user.id);
  await tx.commit({ onUnique: ErrorCode.CONFLICT });
  return c.json({ score, pay, xp, points });
});

/**
 * One mission step: the server re-generates the step, scores the answer and appends the score. Steps go in order;
 * the guarded UPDATE (progress must still be what was read) makes a double submit a conflict, not a second score.
 * The answer key comes back so the player sees what was right (the step cannot be retried).
 */
jobs.post('/shift/step', async (c) => {
  requireActive(c);
  rateLimit(`shift_step:${c.var.user!.id}`, 30, c.var.now);
  const { shiftId, step, answer } = await parseBody(c, ShiftStepSchema);
  const db = c.var.db;
  const now = c.var.now;
  const s = assertFound(await db.prepare('SELECT * FROM job_shifts WHERE id = ? AND user_id = ?').bind(shiftId, c.var.user!.id).first<ShiftRow>(), 'shift');
  if (s.status !== 'active' || !s.template) fail(ErrorCode.CONFLICT, 'No active mission');
  if (now > s.expires_at) {
    await endShift(db, now, s, 'expired');
    fail(ErrorCode.INVALID_STATE, 'The shift has expired');
  }
  const m = missionOf(s);
  const done = progressOf(s);
  if (step !== done.length || step >= m.steps.length) fail(ErrorCode.CONFLICT, 'Not the current step', { current: done.length });
  const st = m.steps[step]!;
  const score = scoreStep(st, answer);
  const next = [...done, Math.round(score * 1000)];
  await new Tx(db, now)
    .sql("UPDATE job_shifts SET progress = ? WHERE id = ? AND status = 'active' AND progress = ?", JSON.stringify(next), s.id, s.progress ?? '[]')
    .assertChanged()
    .commit({ onAssert: ErrorCode.CONFLICT, message: 'This step was already submitted' });
  return c.json({ step, score, solution: solveStep(st), progress: next, done: next.length === m.steps.length });
});

jobs.post('/shift/abandon', async (c) => {
  const u = requireUser(c);
  const s = await c.var.db.prepare("SELECT id, building_id, reserved FROM job_shifts WHERE user_id = ? AND status = 'active'").bind(u.id).first<{ id: number; building_id: number; reserved: number }>();
  if (s) await endShift(c.var.db, c.var.now, s, 'abandoned');
  return c.json({ ok: true });
});

// ---------- NPC delivery contracts (city-issued, daily, limited pool) ----------

jobs.get('/contracts', async (c) => {
  requireUser(c);
  const db = c.var.db;
  const now = c.var.now;
  const day = utcDay(now);
  const specs = npcContractsForDay(day, c.var.cfg.dailyNpcContracts);
  const end = Date.parse(`${day}T00:00:00Z`) + 86400_000;
  await db.batch(
    specs.map((s) =>
      db
        .prepare("INSERT OR IGNORE INTO contracts (issuer_type, issuer_id, day, slot, item_id, qty_required, reward_per_unit, xp_per_unit, expires_at, created_at) VALUES ('npc', 1, ?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(day, s.slot, s.itemId, s.qty, s.rewardPerUnit, s.xp, end, now),
    ),
  );
  const rows = await db.prepare("SELECT * FROM contracts WHERE status = 'open' AND expires_at > ? ORDER BY id DESC LIMIT 30").bind(now).all();
  return c.json({ items: rows.results });
});

jobs.post('/contracts/:id/deliver', async (c) => {
  requireActive(c);
  const id = intParam(c, 'id');
  const { qty } = await parseBody(c, ContractDeliverSchema);
  const db = c.var.db;
  const now = c.var.now;
  const p = await loadPlayer(c);
  const ct = assertFound(await db.prepare('SELECT * FROM contracts WHERE id = ?').bind(id).first<{ id: number; item_id: string; qty_required: number; qty_delivered: number; reward_per_unit: number; xp_per_unit: number; status: string; expires_at: number }>(), 'contract');
  if (ct.status !== 'open' || ct.expires_at <= now) fail(ErrorCode.INVALID_STATE, 'Contract is closed');
  const q = Math.min(qty, ct.qty_required - ct.qty_delivered);
  if (q <= 0) fail(ErrorCode.INVALID_STATE, 'Contract already filled');
  const payout = q * ct.reward_per_unit;
  const cnt = await counters(db, p.user.id, utcDay(now), ['pts_contract']);
  const tx = new Tx(db, now);
  tx.sql("UPDATE contracts SET qty_delivered = qty_delivered + ?, status = CASE WHEN qty_delivered + ? >= qty_required THEN 'filled' ELSE status END WHERE id = ? AND status = 'open'", q, q, id).assertChanged();
  tx.removeItem({ type: 'user', id: p.user.id }, ct.item_id, q);
  tx.transfer({ from: MINT, to: userWallet(p.user.id), amount: payout, type: 'contract_pay', key: idempotencyKey(c, `contract:${id}`), initiator: p.user.id, ref: ['contract', id] });
  tx.sql('INSERT INTO contract_contributions (contract_id, user_id, qty, payout, created_at) VALUES (?, ?, ?, ?, ?)', id, p.user.id, q, payout, now);
  grantXp(tx, p, Math.min(100, q * ct.xp_per_unit), 'trade');
  awardPoints(tx, c.var.cfg, p, 'contract', cnt.pts_contract ?? 0, {}, Math.min(4, 1 + Math.floor(payout / 1000)));
  await tx.commit({ onAssert: ErrorCode.INSUFFICIENT_ITEMS, onCheck: ErrorCode.CONFLICT, message: 'Not enough items or the contract was filled' });
  return c.json({ delivered: q, payout });
});

// ======================= Shops (NPC) =======================

export const shops = new Hono<AppEnv>();

async function shopOf(c: Parameters<typeof intParam>[0]) {
  const id = intParam(c, 'buildingId');
  const b = assertFound(await getBuildingRow(c.var.db, id), 'building');
  const def = getBuilding(b.type);
  const shop = def?.shop ? SHOP_MAP.get(def.shop) : undefined;
  if (!shop || b.status !== 'active') return fail(ErrorCode.NOT_FOUND, 'No shop here');
  return { b, shop };
}

shops.get('/:buildingId', async (c) => {
  const { b, shop } = await shopOf(c);
  const day = utcDay(c.var.now);
  const items = shop.sells.map((s) => ({ itemId: s.itemId, price: shopPrice(getItem(s.itemId)!, s.markup) }));
  let buys: { itemId: string; price: number }[] = [];
  if (shop.buys && c.var.user) {
    const inv = await c.var.db.prepare("SELECT item_id FROM inventory WHERE owner_type = 'user' AND owner_id = ? AND qty > 0").bind(c.var.user.id).all<{ item_id: string }>();
    buys = inv.results
      .map((r) => getItem(r.item_id))
      .filter((i) => i?.npcSellable)
      .map((i) => ({ itemId: i!.id, price: npcBuyPrice(i!, demandPermille(i!.id, day)) }));
  }
  return c.json({ buildingId: b.id, shop: shop.id, items, buys });
});

shops.post('/:buildingId/buy', async (c) => {
  requireActive(c);
  rateLimit(`shop:${c.var.user!.id}`, 40, c.var.now);
  const { b, shop } = await shopOf(c);
  const { itemId, qty } = await parseBody(c, BuySchema);
  const entry = shop.sells.find((s) => s.itemId === itemId);
  if (!entry) return fail(ErrorCode.BAD_REQUEST, 'Not sold here');
  const p = await loadPlayer(c);
  requireAt(p, b.id);
  const item = getItem(itemId)!;
  const total = shopPrice(item, entry.markup) * qty;
  if ((await walletBalance(c.var.db, userWallet(p.user.id))) < total) fail(ErrorCode.INSUFFICIENT_FUNDS, 'Not enough PC');
  const city = b.city_id ? await c.var.db.prepare('SELECT tax_bp FROM cities WHERE id = ?').bind(b.city_id).first<{ tax_bp: number }>() : null;
  const tax = city ? Math.floor((total * city.tax_bp) / 10_000) : 0;
  const key = idempotencyKey(c, `shop:${b.id}`);
  const tx = new Tx(c.var.db, c.var.now);
  // In a shop a player owns, the owner keeps a margin of every sale in the business till.
  const margin = isEmployer(b) ? Math.floor((total * c.var.cfg.businessShopMarginBp) / 10_000) : 0;
  if (margin > 0) {
    ensureTill(tx, b.id);
    tx.transfer({ from: userWallet(p.user.id), to: tillWallet(b.id), amount: margin, type: 'shop_margin', key: `${key}:margin`, group: key, ref: ['building', b.id], memo: itemId });
  }
  tx.transfer({ from: userWallet(p.user.id), to: SINK, amount: total - tax - margin, type: 'shop_purchase', key, group: key, initiator: p.user.id, ref: ['building', b.id], memo: itemId });
  if (tax > 0) tx.transfer({ from: userWallet(p.user.id), to: cityWallet(b.city_id!), amount: tax, type: 'sales_tax', key: `${key}:tax`, group: key, ref: ['building', b.id] });
  tx.addItem({ type: 'user', id: p.user.id }, itemId, qty, 'earned');
  await tx.commit({ onUnique: ErrorCode.CONFLICT, message: 'Purchase already processed' });
  return c.json({ itemId, qty, total, tax });
});

shops.post('/:buildingId/sell', async (c) => {
  requireActive(c);
  rateLimit(`shop:${c.var.user!.id}`, 40, c.var.now);
  const { b, shop } = await shopOf(c);
  if (!shop.buys) return fail(ErrorCode.BAD_REQUEST, 'This shop does not buy items');
  const { itemId, qty } = await parseBody(c, SellNpcSchema);
  const item = getItem(itemId);
  if (!item?.npcSellable) return fail(ErrorCode.BAD_REQUEST, 'The market does not buy this item');
  const p = await loadPlayer(c);
  requireAt(p, b.id);
  const day = utcDay(c.var.now);
  const price = npcBuyPrice(item, demandPermille(itemId, day));
  const total = price * qty;
  const cnt = await counters(c.var.db, p.user.id, day, ['npc_sales_pc']);
  const DAILY_CAP = 8000;
  if ((cnt.npc_sales_pc ?? 0) + total > DAILY_CAP) fail(ErrorCode.LIMIT_REACHED, `Daily NPC sales limit is ${DAILY_CAP} PC — sell to players on the marketplace`);
  const tx = new Tx(c.var.db, c.var.now);
  tx.removeItem({ type: 'user', id: p.user.id }, itemId, qty);
  tx.transfer({ from: MINT, to: userWallet(p.user.id), amount: total, type: 'npc_sale', key: idempotencyKey(c, `npcsell:${b.id}`), initiator: p.user.id, memo: itemId });
  tx.bump(p.user.id, day, 'npc_sales_pc', total);
  await tx.commit({ onAssert: ErrorCode.INSUFFICIENT_ITEMS, message: 'Not enough items' });
  return c.json({ itemId, qty, total, price });
});

// ======================= Inventory =======================

export const inventory = new Hono<AppEnv>();

inventory.get('/', async (c) => {
  const u = requireUser(c);
  const rows = await c.var.db.prepare("SELECT item_id, qty, provenance FROM inventory WHERE owner_type = 'user' AND owner_id = ? AND qty > 0 ORDER BY item_id").bind(u.id).all<{ item_id: string; qty: number; provenance: string }>();
  return c.json({ items: rows.results.map((r) => ({ itemId: r.item_id, qty: r.qty, provenance: r.provenance })) });
});

inventory.post('/use', async (c) => {
  requireActive(c);
  const { itemId } = await parseBody(c, UseItemSchema);
  const item = getItem(itemId);
  if (!item?.energy && item?.use !== 'energy_full') return fail(ErrorCode.BAD_REQUEST, 'This item cannot be used');
  const p = await loadPlayer(c);
  const cfg = c.var.cfg;
  const now = c.var.now;
  const day = utcDay(now);
  const e = energyNow(c, p);
  if (e.energy >= e.max) fail(ErrorCode.INVALID_STATE, 'Energy is already full');
  if (item.use === 'energy_full') {
    // Premium energy cell: refills to max, outside the daily food cap.
    const tx = new Tx(c.var.db, now);
    tx.removeItem({ type: 'user', id: p.user.id }, itemId, 1);
    tx.sql(
      'UPDATE player_profiles SET energy = ?, energy_updated_at = ?, updated_at = ? WHERE user_id = ? AND energy = ? AND energy_updated_at = ?',
      e.max, now, now, p.user.id, p.profile.energy, p.profile.energy_updated_at,
    ).assertChanged();
    await tx.commit({ onAssert: ErrorCode.INSUFFICIENT_ITEMS, message: 'No energy cells (or energy changed)' });
    return c.json({ energy: e.max, gained: e.max - e.energy });
  }
  const used = p.profile.food_day === day ? p.profile.food_energy : 0;
  if (used >= cfg.foodEnergyDailyCap) fail(ErrorCode.LIMIT_REACHED, 'You are full for today');
  const gain = Math.min(item.energy!, e.max - e.energy, cfg.foodEnergyDailyCap - used);
  const tx = new Tx(c.var.db, now);
  tx.removeItem({ type: 'user', id: p.user.id }, itemId, 1);
  tx.sql(
    'UPDATE player_profiles SET energy = ?, energy_updated_at = ?, food_day = ?, food_energy = ?, updated_at = ? WHERE user_id = ? AND energy = ? AND energy_updated_at = ?',
    e.energy + gain, e.energy + gain >= e.max ? now : e.updatedAt, day, used + gain, now, p.user.id, p.profile.energy, p.profile.energy_updated_at,
  ).assertChanged();
  await tx.commit({ onAssert: ErrorCode.CONFLICT });
  return c.json({ energy: e.energy + gain, gained: gain });
});

/** Gift items to another player (tradable items only). */
inventory.post('/gift', async (c) => {
  requireActive(c);
  rateLimit(`gift:${c.var.user!.id}`, 10, c.var.now);
  const body = await parseBody(c, z.object({ toPlayer: z.string().regex(/^[A-Z0-9]{6,10}$/), itemId: z.string().regex(/^[a-z0-9_]{2,40}$/), qty: z.number().int().min(1).max(9999) }));
  const item = getItem(body.itemId);
  if (!item?.tradable) return fail(ErrorCode.BAD_REQUEST, 'This item cannot be transferred');
  const p = await loadPlayer(c);
  const to = assertFound(await profileByPublicId(c.var.db, body.toPlayer), 'player');
  if (to.user_id === p.user.id) fail(ErrorCode.BAD_REQUEST, 'Cannot gift to yourself');
  if (await isBlocked(c.var.db, p.user.id, to.user_id)) fail(ErrorCode.FORBIDDEN, 'Interaction blocked');
  const tx = new Tx(c.var.db, c.var.now);
  tx.moveItem({ type: 'user', id: p.user.id }, { type: 'user', id: to.user_id }, body.itemId, body.qty);
  propagateTaint(tx, p.user.id, to.user_id);
  tx.notify(to.user_id, 'gift_received', { from: p.profile.name, itemId: body.itemId, qty: body.qty });
  await tx.commit({ onAssert: ErrorCode.INSUFFICIENT_ITEMS, message: 'Not enough items' });
  return c.json({ ok: true });
});

// ======================= Bank =======================

export const bank = new Hono<AppEnv>();

bank.get('/', async (c) => {
  const p = await loadPlayer(c);
  const db = c.var.db;
  const now = c.var.now;
  // Lazy savings interest (whole days since the last accrual), capped.
  const sav = await db.prepare("SELECT balance, updated_at FROM wallets WHERE owner_type = 'user' AND owner_id = ? AND kind = 'savings'").bind(p.user.id).first<{ balance: number; updated_at: number }>();
  if (sav && sav.balance > 0) {
    const days = Math.floor((now - sav.updated_at) / 86400_000);
    const interest = savingsInterest(c.var.cfg, sav.balance, days);
    if (interest > 0) {
      const tx = new Tx(db, now);
      tx.sql("UPDATE wallets SET updated_at = ? WHERE owner_type = 'user' AND owner_id = ? AND kind = 'savings' AND updated_at = ?", sav.updated_at + days * 86400_000, p.user.id, sav.updated_at).assertChanged();
      tx.transfer({ from: MINT, to: userWallet(p.user.id, 'savings'), amount: interest, type: 'interest', key: `interest:${p.user.id}:${sav.updated_at}` });
      await tx.commit().catch(() => undefined);
    }
  }
  const cursor = Number(c.req.query('cursor') ?? 0) || Number.MAX_SAFE_INTEGER;
  const [wallets, rows] = await db.batch([
    db.prepare("SELECT id, kind, balance FROM wallets WHERE owner_type = 'user' AND owner_id = ?").bind(p.user.id),
    db
      .prepare(
        `SELECT t.id, t.type, t.amount, t.memo, t.created_at, t.from_wallet, t.to_wallet, fw.owner_type AS f_type, fw.owner_id AS f_id, tw.owner_type AS t_type, tw.owner_id AS t_id
         FROM ledger_transactions t JOIN wallets fw ON fw.id = t.from_wallet JOIN wallets tw ON tw.id = t.to_wallet
         WHERE (t.from_wallet IN (SELECT id FROM wallets WHERE owner_type = 'user' AND owner_id = ?) OR t.to_wallet IN (SELECT id FROM wallets WHERE owner_type = 'user' AND owner_id = ?)) AND t.id < ?
         ORDER BY t.id DESC LIMIT 30`,
      )
      .bind(p.user.id, p.user.id, cursor),
  ]);
  const ws = wallets!.results as { id: number; kind: string; balance: number }[];
  const mine = new Set(ws.map((w) => w.id));
  const tx = rows!.results as { id: number; type: string; amount: number; memo: string | null; created_at: number; from_wallet: number; to_wallet: number; f_type: string; f_id: number; t_type: string; t_id: number }[];
  const ids = new Set<number>();
  for (const r of tx) {
    if (r.f_type === 'user' && r.f_id !== p.user.id) ids.add(r.f_id);
    if (r.t_type === 'user' && r.t_id !== p.user.id) ids.add(r.t_id);
  }
  const names = new Map<number, string>();
  if (ids.size) {
    const nr = await db.prepare(`SELECT user_id, name FROM player_profiles WHERE user_id IN (${[...ids].map(() => '?').join(',')})`).bind(...ids).all<{ user_id: number; name: string }>();
    for (const n of nr.results) names.set(n.user_id, n.name);
  }
  const history: LedgerRowDTO[] = tx.map((r) => {
    const inbound = mine.has(r.to_wallet) && !mine.has(r.from_wallet);
    const internal = mine.has(r.to_wallet) && mine.has(r.from_wallet);
    const otherType = inbound ? r.f_type : r.t_type;
    const otherId = inbound ? r.f_id : r.t_id;
    return {
      id: r.id,
      type: internal ? (ws.find((w) => w.id === r.to_wallet)?.kind === 'savings' ? 'savings_deposit' : 'savings_withdraw') : r.type,
      amount: r.amount,
      direction: inbound ? 'in' : 'out',
      counterparty: otherType === 'user' ? (names.get(otherId) ?? null) : null,
      memo: r.memo,
      createdAt: r.created_at,
    };
  });
  const bal = Object.fromEntries(ws.map((w) => [w.kind, w.balance]));
  return c.json({ balance: bal.main ?? 0, savings: bal.savings ?? 0, history, nextCursor: tx.length === 30 ? tx[tx.length - 1]!.id : null });
});

bank.post('/transfer', async (c) => {
  requireActive(c);
  rateLimit(`transfer:${c.var.user!.id}`, 10, c.var.now);
  const body = await parseBody(c, TransferSchema);
  const db = c.var.db;
  const now = c.var.now;
  const cfg = c.var.cfg;
  const p = await loadPlayer(c);
  if (p.profile.level < 2) fail(ErrorCode.LEVEL_TOO_LOW, 'Transfers unlock at level 2');
  const to = assertFound(await profileByPublicId(db, body.toPlayer), 'player');
  if (to.user_id === p.user.id) fail(ErrorCode.BAD_REQUEST, 'Cannot transfer to yourself');
  if (await isBlocked(db, p.user.id, to.user_id)) fail(ErrorCode.FORBIDDEN, 'Interaction blocked');
  const day = utcDay(now);
  const cnt = await counters(db, p.user.id, day, ['transfer_out']);
  if ((cnt.transfer_out ?? 0) + body.amount > cfg.transferDailyLimit) fail(ErrorCode.LIMIT_REACHED, `Daily transfer limit is ${cfg.transferDailyLimit} PC`);
  const fee = feeBp(body.amount, cfg.transferFeeBp);
  if ((await walletBalance(db, userWallet(p.user.id))) < body.amount + fee) fail(ErrorCode.INSUFFICIENT_FUNDS, 'Not enough PC (including the fee)');
  const key = idempotencyKey(c, 'transfer');
  const tx = new Tx(db, now);
  tx.transfer({ from: userWallet(p.user.id), to: userWallet(to.user_id), amount: body.amount, type: 'transfer', key, group: key, initiator: p.user.id, memo: body.memo });
  tx.transfer({ from: userWallet(p.user.id), to: SINK, amount: fee, type: 'transfer_fee', key: `${key}:fee`, group: key, initiator: p.user.id });
  tx.bump(p.user.id, day, 'transfer_out', body.amount);
  propagateTaint(tx, p.user.id, to.user_id);
  tx.notify(to.user_id, 'transfer_received', { from: p.profile.name, amount: body.amount, memo: body.memo });
  await tx.commit({ onUnique: ErrorCode.CONFLICT, message: 'Transfer already processed' });
  return c.json({ amount: body.amount, fee });
});

bank.post('/savings', async (c) => {
  requireActive(c);
  const { direction, amount } = await parseBody(c, SavingsSchema);
  const u = requireUser(c);
  const main = userWallet(u.id);
  const sav = userWallet(u.id, 'savings');
  const [from, to] = direction === 'deposit' ? [main, sav] : [sav, main];
  if ((await walletBalance(c.var.db, from)) < amount) fail(ErrorCode.INSUFFICIENT_FUNDS);
  const tx = new Tx(c.var.db, c.var.now);
  // Deposits restart the interest clock only for the first deposit (updated_at kept otherwise).
  tx.transfer({ from, to, amount, type: direction === 'deposit' ? 'savings_deposit' : 'savings_withdraw', key: idempotencyKey(c, 'savings'), initiator: u.id });
  await tx.commit();
  return c.json({ ok: true });
});

