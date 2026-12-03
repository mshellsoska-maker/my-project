/**
 * Default season calendar: quarterly seasons (UTC). The database may override with explicit rows.
 * Seasons never reset property; they add themed events, a free reward track and decorations.
 */
export interface SeasonTheme {
  slug: string;
  /** Accent color for UI. */
  color: string;
  /** Weather bias / decorations for the client. */
  ambience: 'spring' | 'summer' | 'autumn' | 'winter' | 'industrial' | 'tech';
}

export const SEASON_THEMES: SeasonTheme[] = [
  { slug: 'dawn-of-civilization', color: '#f5b342', ambience: 'spring' },
  { slug: 'summer-horizons', color: '#38c6f4', ambience: 'summer' },
  { slug: 'industrial-age', color: '#d9824a', ambience: 'industrial' },
  { slug: 'winter-city', color: '#9ad4ff', ambience: 'winter' },
  { slug: 'green-future', color: '#4caf6a', ambience: 'spring' },
  { slug: 'age-of-innovation', color: '#8c6cff', ambience: 'tech' },
];

/** Free season track tiers: season points → reward. */
export const SEASON_TRACK: { points: number; reward: { pc?: number; items?: Record<string, number> } }[] = [
  { points: 50, reward: { pc: 500 } },
  { points: 150, reward: { items: { bread: 5, coffee: 5 } } },
  { points: 300, reward: { pc: 1500 } },
  { points: 500, reward: { items: { collectible_lantern: 1 } } },
  { points: 800, reward: { items: { seasonal_scarf_winter: 1 } } },
  { points: 1200, reward: { pc: 4000 } },
  { points: 1800, reward: { items: { collectible_snow_globe: 1 } } },
  { points: 2500, reward: { items: { decor_fountain: 1 }, pc: 6000 } },
];

export interface SeasonWindow {
  /** e.g. "2026-Q4" */
  id: string;
  slug: string;
  startsAt: number;
  endsAt: number;
  theme: SeasonTheme;
  index: number;
}

/** Deterministic quarterly season for a timestamp. */
export function seasonFor(nowMs: number): SeasonWindow {
  const d = new Date(nowMs);
  const year = d.getUTCFullYear();
  const q = Math.floor(d.getUTCMonth() / 3);
  const startsAt = Date.UTC(year, q * 3, 1);
  const endsAt = Date.UTC(year, q * 3 + 3, 1);
  const index = (year - 2026) * 4 + q;
  const theme = SEASON_THEMES[((index % SEASON_THEMES.length) + SEASON_THEMES.length) % SEASON_THEMES.length]!;
  return { id: `${year}-Q${q + 1}`, slug: theme.slug, startsAt, endsAt, theme, index };
}

/** Calendar-month ranking period (UTC). */
export function periodFor(nowMs: number): { id: string; startsAt: number; endsAt: number } {
  const d = new Date(nowMs);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  return {
    id: `${y}-${String(m + 1).padStart(2, '0')}`,
    startsAt: Date.UTC(y, m, 1),
    endsAt: Date.UTC(y, m + 1, 1),
  };
}

export function previousPeriodId(periodId: string): string {
  const [y, m] = periodId.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 2, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function utcDay(nowMs: number): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}
