/**
 * Mission Engine (Update 3.0, phase 1–2): a shift is a short mission made of steps; each step is a reusable work
 * action at a workstation of the building's interior (till, shelves, storage racks, desk). Missions come from
 * templates (Mission Variety Engine picks one the player has not done recently) and are generated from a
 * server-issued seed with the same code on client and server; the server re-generates each step on submission
 * and scores the answer (numbers only). First profession: the shop seller (10 templates).
 *
 * Station ids refer to objects of the shop interior (packages/shared/src/interiors.ts → shop()):
 * sales floor `till`, displays `d1 d2 d3 i1 i2`; storage `r1 r2 r3` (racks) and `desk`.
 */
import { Rng, hash32 } from './rng';

// ---------------------------------------------------------------- products
export type ProductCat = 'bakery' | 'dairy' | 'produce' | 'drinks' | 'household';
export const PRODUCT_CATS: readonly ProductCat[] = ['bakery', 'dairy', 'produce', 'drinks', 'household'];

export interface RetailProduct {
  id: number;
  cat: ProductCat;
  icon: string;
  /** Shelf price in PC (fiction inside the mini-game, never real money). */
  price: number;
  /** Price-book code typed in when a barcode does not scan. */
  code: number;
  fragile?: boolean;
  heavy?: boolean;
}

const P = (cat: ProductCat, icons: [string, number, ('f' | 'h')?][]) => icons.map(([icon, price, tag]) => ({ cat, icon, price, fragile: tag === 'f', heavy: tag === 'h' }));
export const RETAIL_PRODUCTS: readonly RetailProduct[] = [
  ...P('bakery', [['🍞', 18], ['🥐', 12], ['🥖', 15], ['🧁', 9, 'f'], ['🍪', 7]]),
  ...P('dairy', [['🥛', 14, 'h'], ['🧀', 32], ['🥚', 21, 'f'], ['🧈', 19], ['🍦', 11]]),
  ...P('produce', [['🍎', 6], ['🍌', 5], ['🥕', 4], ['🥦', 8], ['🍇', 16, 'f']]),
  ...P('drinks', [['🧃', 9], ['☕', 27], ['🥤', 8], ['🍵', 23], ['🍾', 45, 'h']]),
  ...P('household', [['🧴', 24], ['🧻', 17, 'h'], ['🧽', 6], ['🪥', 13], ['🧼', 10]]),
].map((p, id) => ({ ...p, id, code: 101 + id * 7 }));

export const productsOf = (cat: ProductCat) => RETAIL_PRODUCTS.filter((p) => p.cat === cat);

/** Sales-floor displays (object ids) in a fixed order; the layout maps each one to a product category. */
export const DISPLAYS = ['d1', 'd2', 'd3', 'i1', 'i2'] as const;
export type DisplayId = (typeof DISPLAYS)[number];

/** Category on each display of a building: stable per building, different between buildings. */
export function shopLayout(buildingId: number): ProductCat[] {
  const r = new Rng(hash32(buildingId, 0x5e11));
  return r.shuffle([...PRODUCT_CATS]);
}

// ---------------------------------------------------------------- steps
export type StepKind = 'scan' | 'till' | 'pickup' | 'shelve' | 'find' | 'pricetags' | 'receive' | 'refund' | 'count' | 'pack';
export type StationId = 'till' | DisplayId | 'r1' | 'r2' | 'r3' | 'desk' | 'floor';
export type StationRoom = 'floor' | 'storage';

/** Basket at the till; `damaged` barcodes must be typed in from the price book. */
export interface ScanPayload {
  items: { product: number; damaged: boolean }[];
}
/** Pay for the basket: total, then change (cash) or only the total (card). */
export interface TillPayload {
  lines: { product: number; price: number; qty: number; discountPct: number }[];
  paid: number;
  card: boolean;
}
/** Storage rack: bring exactly `qty` of `product`; boxes are labelled. */
export interface PickupPayload {
  product: number;
  qty: number;
  boxes: { product: number; qty: number }[];
}
/** Front the shelf: earliest expiry in front, expired items out. `today` = current day number. */
export interface ShelvePayload {
  product: number;
  today: number;
  items: { expires: number }[];
}
/** Customers ask where products are: answer with the display that holds each. */
export interface FindPayload {
  layout: ProductCat[];
  asks: number[];
}
/** Shelf tags vs. the price list: flag the wrong ones. */
export interface PricetagsPayload {
  tags: { product: number; shown: number }[];
}
/** Delivery note vs. what arrived: per line ok / short / extra. */
export interface ReceivePayload {
  lines: { product: number; ordered: number; arrived: number }[];
}
/** Returns desk: refund / exchange / decline according to the store policy (RETURN_DAYS). */
export interface RefundPayload {
  cases: { product: number; days: number; receipt: boolean; opened: boolean }[];
}
/** Count stock of the asked products on a messy shelf. */
export interface CountPayload {
  shelf: number[];
  asks: number[];
}
/** Pack an online order: heavy first, fragile last. */
export interface PackPayload {
  items: number[];
}

export type StepPayload = ScanPayload | TillPayload | PickupPayload | ShelvePayload | FindPayload | PricetagsPayload | ReceivePayload | RefundPayload | CountPayload | PackPayload;

export interface MissionStep {
  kind: StepKind;
  station: StationId;
  room: StationRoom;
  payload: StepPayload;
}

export interface Mission {
  template: string;
  /** Category per display (DISPLAYS order). */
  layout: ProductCat[];
  steps: MissionStep[];
}

/** Store policy shown at the returns desk. */
export const RETURN_DAYS = 14;
export const REFUND = 0;
export const EXCHANGE = 1;
export const DECLINE = 2;
export const OK = 0;
export const SHORT = 1;
export const EXTRA = 2;

/** Correct decision for a return case: hygiene goods (household) cannot come back once opened. */
export function refundRule(c: RefundPayload['cases'][number]): number {
  if (c.days > RETURN_DAYS) return DECLINE;
  if (c.opened && RETAIL_PRODUCTS[c.product]!.cat === 'household') return DECLINE;
  return c.receipt ? REFUND : EXCHANGE;
}

export function tillTotal(p: TillPayload): number {
  return p.lines.reduce((s, l) => s + Math.floor((l.price * l.qty * (100 - l.discountPct)) / 100), 0);
}

/** Notes and coins for change, largest first. */
export const TILL_DENOMS = [500, 100, 50, 10, 5, 1] as const;
export function fewestCoins(amount: number): number {
  let n = 0;
  let left = amount;
  for (const d of TILL_DENOMS) {
    n += Math.floor(left / d);
    left %= d;
  }
  return n;
}

// ---------------------------------------------------------------- templates
export type MissionSize = 'quick' | 'standard';
export interface StepSpec {
  kind: StepKind;
  /** Fixed station, or 'display' = a display chosen by the generator, 'rack' = one of the racks. */
  at: StationId | 'display' | 'rack';
}
export interface MissionTemplate {
  id: string;
  size: MissionSize;
  steps: StepSpec[];
  /** Minimum difficulty (1..5) at which the template is offered. */
  minDifficulty: number;
}

/** Seller templates: different action sequences, not number swaps. */
export const SELLER_TEMPLATES: readonly MissionTemplate[] = [
  { id: 'rush_hour', size: 'quick', minDifficulty: 1, steps: [{ kind: 'scan', at: 'till' }, { kind: 'till', at: 'till' }] },
  { id: 'opening', size: 'standard', minDifficulty: 1, steps: [{ kind: 'pricetags', at: 'display' }, { kind: 'shelve', at: 'display' }] },
  { id: 'delivery', size: 'standard', minDifficulty: 1, steps: [{ kind: 'receive', at: 'desk' }, { kind: 'pickup', at: 'rack' }, { kind: 'shelve', at: 'display' }] },
  { id: 'restock', size: 'quick', minDifficulty: 1, steps: [{ kind: 'pickup', at: 'rack' }, { kind: 'shelve', at: 'display' }] },
  { id: 'customer_help', size: 'standard', minDifficulty: 1, steps: [{ kind: 'find', at: 'floor' }, { kind: 'scan', at: 'till' }, { kind: 'till', at: 'till' }] },
  { id: 'online_order', size: 'standard', minDifficulty: 2, steps: [{ kind: 'find', at: 'floor' }, { kind: 'pack', at: 'till' }] },
  { id: 'returns', size: 'quick', minDifficulty: 2, steps: [{ kind: 'refund', at: 'till' }, { kind: 'find', at: 'floor' }] },
  { id: 'inventory', size: 'standard', minDifficulty: 2, steps: [{ kind: 'count', at: 'display' }, { kind: 'count', at: 'display' }] },
  { id: 'price_change', size: 'quick', minDifficulty: 1, steps: [{ kind: 'pricetags', at: 'display' }, { kind: 'pricetags', at: 'display' }] },
  { id: 'big_basket', size: 'standard', minDifficulty: 3, steps: [{ kind: 'scan', at: 'till' }, { kind: 'till', at: 'till' }, { kind: 'pack', at: 'till' }] },
];
export const TEMPLATE_MAP: ReadonlyMap<string, MissionTemplate> = new Map(SELLER_TEMPLATES.map((t) => [t.id, t]));

/**
 * Mission Variety Engine: a template the player has not done in the last `recent` missions, weighted towards
 * ones they have never seen today. Deterministic for a given seed and history.
 */
export function pickTemplate(seed: number, difficulty: number, recent: readonly string[]): MissionTemplate {
  const open = SELLER_TEMPLATES.filter((t) => t.minDifficulty <= difficulty);
  const last = new Set(recent.slice(0, 3));
  const fresh = open.filter((t) => !last.has(t.id));
  const pool = fresh.length ? fresh : open;
  // templates seen anywhere in the history get half the weight of unseen ones
  const seen = new Set(recent);
  const w = pool.map((t) => (seen.has(t.id) ? 1 : 2));
  let r = new Rng(hash32(seed, 0x7e3)).next() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < pool.length; i++) {
    r -= w[i]!;
    if (r < 0) return pool[i]!;
  }
  return pool[pool.length - 1]!;
}

// ---------------------------------------------------------------- generation
const RACKS = ['r1', 'r2', 'r3'] as const;
const STORAGE = new Set<StationId>(['r1', 'r2', 'r3', 'desk']);

function basket(rng: Rng, d: number): number[] {
  const n = 3 + Math.min(4, d) + rng.int(0, 1);
  return Array.from({ length: n }, () => rng.int(0, RETAIL_PRODUCTS.length - 1));
}

/** Generates a whole mission; step payloads may depend on earlier steps (scan → till uses the same basket). */
export function generateMission(templateId: string, seed: number, difficulty: number, buildingId: number): Mission {
  const t = TEMPLATE_MAP.get(templateId);
  if (!t) throw new Error(`unknown template ${templateId}`);
  const d = Math.max(1, Math.min(5, difficulty));
  const rng = new Rng(hash32(seed, buildingId, 0x31551));
  const layout = shopLayout(buildingId);
  const steps: MissionStep[] = [];
  let lastBasket: number[] | null = null;
  let focusCat: ProductCat | null = null;
  const usedDisplays = new Set<number>();
  const pickDisplay = (): number => {
    const free = DISPLAYS.map((_, i) => i).filter((i) => !usedDisplays.has(i));
    const i = rng.pick(free.length ? free : DISPLAYS.map((_, k) => k));
    usedDisplays.add(i);
    return i;
  };
  for (const spec of t.steps) {
    let station: StationId;
    let displayIdx = -1;
    if (spec.at === 'display') {
      // shelve after pickup goes to the display of the product just picked up
      const prev = steps[steps.length - 1];
      if (spec.kind === 'shelve' && prev?.kind === 'pickup') displayIdx = layout.indexOf(RETAIL_PRODUCTS[(prev.payload as PickupPayload).product]!.cat);
      else displayIdx = pickDisplay();
      station = DISPLAYS[displayIdx]!;
    } else if (spec.at === 'rack') station = rng.pick(RACKS);
    else station = spec.at;
    const cat = displayIdx >= 0 ? layout[displayIdx]! : (focusCat ?? rng.pick(PRODUCT_CATS));
    const inCat = productsOf(cat).map((p) => p.id);
    let payload: StepPayload;
    switch (spec.kind) {
      case 'scan': {
        const items = (lastBasket = basket(rng, d));
        const damaged = d >= 2 ? Math.min(2, 1 + Math.floor(d / 4)) : 0;
        const bad = new Set(rng.shuffle(items.map((_, i) => i)).slice(0, damaged));
        payload = { items: items.map((product, i) => ({ product, damaged: bad.has(i) })) } satisfies ScanPayload;
        break;
      }
      case 'till': {
        const items = lastBasket ?? basket(rng, d);
        const counts = new Map<number, number>();
        for (const id of items) counts.set(id, (counts.get(id) ?? 0) + 1);
        const lines = [...counts].map(([product, qty]) => ({ product, price: RETAIL_PRODUCTS[product]!.price, qty, discountPct: 0 }));
        if (d >= 2) lines[rng.int(0, lines.length - 1)]!.discountPct = rng.pick([10, 20, 50]);
        const card = rng.chance(0.3);
        const p: TillPayload = { lines, paid: 0, card };
        const total = tillTotal(p);
        p.paid = card ? total : Math.ceil((total + rng.int(1, 120 + d * 40)) / 50) * 50;
        payload = p;
        break;
      }
      case 'pickup': {
        const product = rng.pick(inCat.length ? inCat : [0]);
        // a subset of the right product's boxes adds up to the request; other boxes are distractors
        const right = Array.from({ length: 2 + Math.min(2, d - 1) }, () => rng.int(2, 6 + d));
        const need = right.slice(0, rng.int(1, right.length)).reduce((a, b) => a + b, 0);
        const others = Array.from({ length: 2 + Math.min(2, d) }, () => ({ product: rng.pick(RETAIL_PRODUCTS.filter((x) => x.id !== product)).id, qty: rng.int(2, 10) }));
        payload = { product, qty: need, boxes: rng.shuffle([...right.map((qty) => ({ product, qty })), ...others]) } satisfies PickupPayload;
        break;
      }
      case 'shelve': {
        const prev = steps[steps.length - 1];
        const product = prev?.kind === 'pickup' ? (prev.payload as PickupPayload).product : rng.pick(inCat);
        const today = rng.int(10, 20);
        const n = 4 + Math.min(3, d);
        const expired = d >= 2 ? rng.int(1, Math.min(2, d - 1)) : 0;
        const items = Array.from({ length: n }, (_, i) => ({ expires: i < expired ? today - rng.int(1, 3) : today + rng.int(1, 12) }));
        payload = { product, today, items: rng.shuffle(items) } satisfies ShelvePayload;
        break;
      }
      case 'find': {
        const n = 2 + Math.min(2, Math.floor(d / 2));
        const prev = steps[steps.length - 1];
        // after a refund the exchanged/refunded goods go back to their shelves
        const asks = prev?.kind === 'refund' ? (prev.payload as RefundPayload).cases.map((c) => c.product) : Array.from({ length: n }, () => rng.int(0, RETAIL_PRODUCTS.length - 1));
        if (t.id === 'online_order') lastBasket = asks;
        payload = { layout, asks } satisfies FindPayload;
        break;
      }
      case 'pricetags': {
        const prods = rng.shuffle([...inCat]).slice(0, 4 + Math.min(1, d - 1));
        const wrong = new Set(rng.shuffle(prods.map((_, i) => i)).slice(0, 1 + Math.min(2, Math.floor(d / 2))));
        payload = {
          tags: prods.map((product, i) => {
            const real = RETAIL_PRODUCTS[product]!.price;
            if (!wrong.has(i)) return { product, shown: real };
            const delta = rng.pick([2, 3, 5, 10]) * (rng.chance(0.5) ? 1 : -1);
            return { product, shown: real + delta > 0 ? real + delta : real + Math.abs(delta) };
          }),
        } satisfies PricetagsPayload;
        break;
      }
      case 'receive': {
        const prods = rng.shuffle(RETAIL_PRODUCTS.map((p) => p.id)).slice(0, 3 + Math.min(2, d - 1));
        payload = {
          lines: prods.map((product) => {
            const ordered = rng.int(4, 12);
            const r = rng.next();
            const arrived = r < 0.55 ? ordered : r < 0.8 ? ordered - rng.int(1, 3) : ordered + rng.int(1, 3);
            return { product, ordered, arrived };
          }),
        } satisfies ReceivePayload;
        focusCat = RETAIL_PRODUCTS[(payload as ReceivePayload).lines[0]!.product]!.cat;
        break;
      }
      case 'refund': {
        const n = 2 + Math.min(1, d - 1);
        payload = {
          cases: Array.from({ length: n }, () => ({ product: rng.int(0, RETAIL_PRODUCTS.length - 1), days: rng.chance(0.25) ? rng.int(RETURN_DAYS + 1, 30) : rng.int(1, RETURN_DAYS), receipt: rng.chance(0.65), opened: rng.chance(0.4) })),
        } satisfies RefundPayload;
        break;
      }
      case 'count': {
        const asks = rng.shuffle([...inCat]).slice(0, d >= 4 ? 3 : 2);
        const shelf: number[] = [];
        const size = 9 + Math.min(6, d * 2);
        for (let i = 0; i < size; i++) shelf.push(rng.pick(inCat));
        payload = { shelf, asks } satisfies CountPayload;
        break;
      }
      case 'pack': {
        const items = lastBasket ? [...new Set(lastBasket)].slice(0, 6) : basket(rng, d).slice(0, 5);
        // at least one heavy and one fragile item so the order matters
        const heavy = RETAIL_PRODUCTS.filter((p) => p.heavy).map((p) => p.id);
        const fragile = RETAIL_PRODUCTS.filter((p) => p.fragile).map((p) => p.id);
        if (!items.some((i) => RETAIL_PRODUCTS[i]!.heavy)) items.push(rng.pick(heavy));
        if (!items.some((i) => RETAIL_PRODUCTS[i]!.fragile)) items.push(rng.pick(fragile));
        payload = { items: rng.shuffle([...new Set(items)]) } satisfies PackPayload;
        break;
      }
    }
    steps.push({ kind: spec.kind, station, room: STORAGE.has(station) ? 'storage' : 'floor', payload });
  }
  return { template: t.id, layout, steps };
}

// ---------------------------------------------------------------- scoring
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const packRank = (id: number) => (RETAIL_PRODUCTS[id]!.heavy ? 0 : RETAIL_PRODUCTS[id]!.fragile ? 2 : 1);

/**
 * Scores one step in [0, 1]; invalid answers score 0. Answers (all non-negative ints):
 * scan: product code per scan · till: [total, ...coins per TILL_DENOMS] (card: [total]) · pickup: box indices ·
 * shelve: item indices front→back, expired left out · find: display index per ask · pricetags: flagged tag indices ·
 * receive: OK/SHORT/EXTRA per line · refund: REFUND/EXCHANGE/DECLINE per case · count: count per ask ·
 * pack: item indices bottom→top.
 */
export function scoreStep(step: Pick<MissionStep, 'kind' | 'payload'>, answer: readonly number[]): number {
  switch (step.kind) {
    case 'scan': {
      const p = step.payload as ScanPayload;
      const want = new Map<number, number>();
      for (const it of p.items) {
        const code = RETAIL_PRODUCTS[it.product]!.code;
        want.set(code, (want.get(code) ?? 0) + 1);
      }
      let hit = 0;
      let extra = 0;
      for (const code of answer) {
        const n = want.get(code) ?? 0;
        if (n > 0) {
          hit++;
          want.set(code, n - 1);
        } else extra++;
      }
      return clamp01(hit / p.items.length - 0.25 * extra);
    }
    case 'till': {
      const p = step.payload as TillPayload;
      const total = tillTotal(p);
      if (p.card) return answer.length >= 1 && answer[0] === total ? 1 : 0;
      if (answer.length !== 1 + TILL_DENOMS.length) return 0;
      const change = p.paid - total;
      const coins = answer.slice(1);
      const given = coins.reduce((s, n, i) => s + n * TILL_DENOMS[i]!, 0);
      const count = coins.reduce((s, n) => s + n, 0);
      let s = 0;
      if (answer[0] === total) s += 0.4;
      if (given === change) s += 0.4;
      if (given === change && count === fewestCoins(change)) s += 0.2;
      return s;
    }
    case 'pickup': {
      const p = step.payload as PickupPayload;
      const idx = new Set(answer);
      if (idx.size !== answer.length || answer.some((i) => i >= p.boxes.length)) return 0;
      let qty = 0;
      let wrong = 0;
      for (const i of idx) {
        const b = p.boxes[i]!;
        if (b.product === p.product) qty += b.qty;
        else wrong++;
      }
      if (qty === p.qty && wrong === 0) return 1;
      return clamp01(0.6 * Math.min(qty, p.qty) / p.qty - 0.3 * wrong - (qty > p.qty ? 0.2 : 0));
    }
    case 'shelve': {
      const p = step.payload as ShelvePayload;
      const keep = p.items.map((it, i) => ({ ...it, i })).filter((it) => it.expires >= p.today);
      const idx = new Set(answer);
      if (idx.size !== answer.length || answer.some((i) => i >= p.items.length)) return 0;
      const wrongOut = keep.filter((k) => !idx.has(k.i)).length;
      const expiredKept = answer.filter((i) => p.items[i]!.expires < p.today).length;
      // ordering: adjacent pairs in the answer that respect "earliest expiry first"
      let good = 0;
      for (let k = 1; k < answer.length; k++) if (p.items[answer[k - 1]!]!.expires <= p.items[answer[k]!]!.expires) good++;
      const order = answer.length > 1 ? good / (answer.length - 1) : 1;
      return clamp01(0.6 * order + 0.4 - 0.25 * expiredKept - 0.2 * wrongOut);
    }
    case 'find': {
      const p = step.payload as FindPayload;
      if (answer.length !== p.asks.length) return 0;
      const ok = p.asks.filter((prod, i) => p.layout[answer[i]!] === RETAIL_PRODUCTS[prod]!.cat).length;
      return ok / p.asks.length;
    }
    case 'pricetags': {
      const p = step.payload as PricetagsPayload;
      const wrong = new Set(p.tags.map((t, i) => (t.shown !== RETAIL_PRODUCTS[t.product]!.price ? i : -1)).filter((i) => i >= 0));
      const flagged = new Set(answer);
      let tp = 0;
      let fp = 0;
      for (const i of flagged) if (wrong.has(i)) tp++;
      else fp++;
      return clamp01((tp - fp) / wrong.size);
    }
    case 'receive': {
      const p = step.payload as ReceivePayload;
      if (answer.length !== p.lines.length) return 0;
      const ok = p.lines.filter((l, i) => answer[i] === (l.arrived === l.ordered ? OK : l.arrived < l.ordered ? SHORT : EXTRA)).length;
      return ok / p.lines.length;
    }
    case 'refund': {
      const p = step.payload as RefundPayload;
      if (answer.length !== p.cases.length) return 0;
      return p.cases.filter((c, i) => answer[i] === refundRule(c)).length / p.cases.length;
    }
    case 'count': {
      const p = step.payload as CountPayload;
      if (answer.length !== p.asks.length) return 0;
      return p.asks.filter((prod, i) => answer[i] === p.shelf.filter((x) => x === prod).length).length / p.asks.length;
    }
    case 'pack': {
      const p = step.payload as PackPayload;
      const idx = new Set(answer);
      if (answer.length !== p.items.length || idx.size !== answer.length || answer.some((i) => i >= p.items.length)) return 0;
      let good = 0;
      for (let k = 1; k < answer.length; k++) if (packRank(p.items[answer[k - 1]!]!) <= packRank(p.items[answer[k]!]!)) good++;
      return answer.length > 1 ? good / (answer.length - 1) : 1;
    }
  }
}

/** A correct answer for a step (used by tests and to show the player the solution after scoring). */
export function solveStep(step: Pick<MissionStep, 'kind' | 'payload'>): number[] {
  switch (step.kind) {
    case 'scan':
      return (step.payload as ScanPayload).items.map((it) => RETAIL_PRODUCTS[it.product]!.code);
    case 'till': {
      const p = step.payload as TillPayload;
      const total = tillTotal(p);
      if (p.card) return [total];
      let left = p.paid - total;
      return [total, ...TILL_DENOMS.map((d) => {
        const n = Math.floor(left / d);
        left -= n * d;
        return n;
      })];
    }
    case 'pickup': {
      const p = step.payload as PickupPayload;
      const right = p.boxes.map((b, i) => ({ ...b, i })).filter((b) => b.product === p.product);
      for (let mask = 1; mask < 1 << right.length; mask++) {
        const pick = right.filter((_, k) => mask & (1 << k));
        if (pick.reduce((s, b) => s + b.qty, 0) === p.qty) return pick.map((b) => b.i);
      }
      return [];
    }
    case 'shelve': {
      const p = step.payload as ShelvePayload;
      return p.items.map((it, i) => ({ ...it, i })).filter((it) => it.expires >= p.today).sort((a, b) => a.expires - b.expires).map((it) => it.i);
    }
    case 'find': {
      const p = step.payload as FindPayload;
      return p.asks.map((prod) => p.layout.indexOf(RETAIL_PRODUCTS[prod]!.cat));
    }
    case 'pricetags':
      return (step.payload as PricetagsPayload).tags.map((t, i) => (t.shown !== RETAIL_PRODUCTS[t.product]!.price ? i : -1)).filter((i) => i >= 0);
    case 'receive':
      return (step.payload as ReceivePayload).lines.map((l) => (l.arrived === l.ordered ? OK : l.arrived < l.ordered ? SHORT : EXTRA));
    case 'refund':
      return (step.payload as RefundPayload).cases.map(refundRule);
    case 'count': {
      const p = step.payload as CountPayload;
      return p.asks.map((prod) => p.shelf.filter((x) => x === prod).length);
    }
    case 'pack': {
      const p = step.payload as PackPayload;
      return p.items.map((id, i) => ({ r: packRank(id), i })).sort((a, b) => a.r - b.r).map((x) => x.i);
    }
  }
}

/** Mission score: mean of step scores (each in [0, 1]). */
export function missionScore(stepScores: readonly number[], steps: number): number {
  if (stepScores.length < steps || steps === 0) return 0;
  return stepScores.slice(0, steps).reduce((a, b) => a + b, 0) / steps;
}
