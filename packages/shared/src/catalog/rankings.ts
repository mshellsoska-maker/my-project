/**
 * Ranking categories. Points come only from verified useful actions with daily caps.
 * Wealth is never a ranking input; spending is never a public metric.
 */
export const RANKING_CATEGORIES = [
  'global',
  'f2p',
  'business',
  'builders',
  'organizations',
  'cities',
  'professions',
] as const;
export type RankingCategory = (typeof RANKING_CATEGORIES)[number];

/** Action → points and the categories it feeds. */
export interface PointRule {
  points: number;
  categories: RankingCategory[];
  /** Key in config.rankingDailyCaps — counts actions per UTC day. */
  capKey: string;
}

export const POINT_RULES = {
  shift: { points: 5, categories: ['global', 'f2p', 'professions'], capKey: 'shift' },
  contract: { points: 15, categories: ['global', 'f2p', 'business'], capKey: 'contract' },
  production: { points: 4, categories: ['global', 'f2p', 'business'], capKey: 'production' },
  construction: { points: 40, categories: ['global', 'f2p', 'builders'], capKey: 'construction' },
  contribution: { points: 6, categories: ['global', 'f2p', 'builders'], capKey: 'contribution' },
  expansion: { points: 12, categories: ['global', 'f2p', 'builders'], capKey: 'expansion' },
} as const satisfies Record<string, PointRule>;
export type PointAction = keyof typeof POINT_RULES;

/** Default virtual rewards per rank band (admin-configurable via ranking_rewards). */
export interface RewardContent {
  pc?: number;
  items?: Record<string, number>;
  title?: string;
}
export interface RewardBand {
  from: number;
  to: number;
  reward: RewardContent;
}

export const DEFAULT_REWARD_BANDS: Record<string, RewardBand[]> = {
  global: [
    { from: 1, to: 1, reward: { pc: 20000, items: { reward_hat_crown: 1, badge_monthly_top10: 1 }, title: 'title_legend' } },
    { from: 2, to: 2, reward: { pc: 12000, items: { reward_top_champion: 1, badge_monthly_top10: 1 }, title: 'title_champion' } },
    { from: 3, to: 3, reward: { pc: 8000, items: { reward_accessory_cape: 1, badge_monthly_top10: 1 }, title: 'title_champion' } },
    { from: 4, to: 10, reward: { pc: 4000, items: { badge_monthly_top10: 1 } } },
    { from: 11, to: 100, reward: { pc: 800, items: { badge_monthly_top100: 1 } } },
  ],
  f2p: [
    { from: 1, to: 1, reward: { pc: 15000, items: { reward_vehicle_gold_car: 1 }, title: 'title_self_made' } },
    { from: 2, to: 3, reward: { pc: 8000, items: { decor_statue: 1 } } },
    { from: 4, to: 10, reward: { pc: 3000, items: { decor_fountain: 1 } } },
    { from: 11, to: 100, reward: { pc: 600, items: { badge_monthly_top100: 1 } } },
  ],
  business: [
    { from: 1, to: 3, reward: { pc: 5000, title: 'title_tycoon' } },
    { from: 4, to: 10, reward: { pc: 2000 } },
  ],
  builders: [
    { from: 1, to: 3, reward: { pc: 5000, title: 'title_master_builder' } },
    { from: 4, to: 10, reward: { pc: 2000 } },
  ],
  professions: [{ from: 1, to: 3, reward: { pc: 2500, title: 'title_professional' } }],
  organizations: [],
  cities: [],
};

export const TITLES = [
  'title_newcomer',
  'title_legend',
  'title_champion',
  'title_self_made',
  'title_tycoon',
  'title_master_builder',
  'title_professional',
  'title_pioneer',
  'title_mayor',
  'title_founder',
  'title_supporter',
] as const;
