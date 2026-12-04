export const SKILLS = [
  'construction',
  'production',
  'logistics',
  'entrepreneurship',
  'management',
  'architecture',
  'trade',
  'urban_development',
  'collecting',
] as const;
export type SkillId = (typeof SKILLS)[number];

/**
 * Mini-task families. Each is generated from a seed and verified on the server. The first four are the classic
 * abstract tasks (still used by championships); the rest are job-themed shift tasks.
 */
export type TaskKind = 'sort' | 'route' | 'cashier' | 'sequence' | 'deliver' | 'stock' | 'load' | 'assemble' | 'register' | 'schedule';

export interface ProfessionDef {
  id: string;
  task: TaskKind;
  skill: SkillId;
  /** Base pay per completed shift at profession level 1, PC. */
  basePay: number;
  /** Minimum character level to take the profession. */
  minLevel: number;
  /** Building types where shifts can be worked. */
  workplaces: string[];
  /** Look of the task (shelf goods, blueprint, receipt). */
  theme?: string;
}

export const PROFESSIONS: ProfessionDef[] = [
  { id: 'courier', task: 'deliver', skill: 'logistics', basePay: 140, minLevel: 1, workplaces: ['warehouse', 'bus_station'] },
  { id: 'seller', task: 'register', skill: 'trade', basePay: 140, minLevel: 1, workplaces: ['clothing_store', 'grocery', 'market', 'home_store', 'cafe', 'car_dealer', 'shop', 'cafe_player'], theme: 'shop' },
  { id: 'warehouse_worker', task: 'stock', skill: 'logistics', basePay: 140, minLevel: 1, workplaces: ['warehouse', 'warehouse_small'], theme: 'warehouse' },
  { id: 'farmer', task: 'stock', skill: 'production', basePay: 135, minLevel: 1, workplaces: ['greenhouse', 'farm'], theme: 'farm' },
  { id: 'factory_worker', task: 'assemble', skill: 'production', basePay: 145, minLevel: 1, workplaces: ['factory', 'sawmill', 'stoneworks', 'metalworks', 'textile_mill'], theme: 'bike' },
  { id: 'builder', task: 'assemble', skill: 'construction', basePay: 150, minLevel: 1, workplaces: ['construction_center'], theme: 'house' },
  { id: 'driver', task: 'deliver', skill: 'logistics', basePay: 160, minLevel: 2, workplaces: ['bus_station'] },
  { id: 'mechanic', task: 'assemble', skill: 'production', basePay: 175, minLevel: 3, workplaces: ['factory', 'car_dealer', 'metalworks'], theme: 'car' },
  { id: 'logistician', task: 'load', skill: 'logistics', basePay: 185, minLevel: 4, workplaces: ['warehouse', 'market', 'bus_station'] },
  { id: 'designer', task: 'sequence', skill: 'architecture', basePay: 185, minLevel: 4, workplaces: ['community_center', 'business_tower', 'skyscraper', 'office', 'tailor'] },
  { id: 'accountant', task: 'register', skill: 'management', basePay: 200, minLevel: 5, workplaces: ['bank', 'business_tower', 'skyscraper', 'office'], theme: 'office' },
  { id: 'programmer', task: 'sequence', skill: 'entrepreneurship', basePay: 220, minLevel: 6, workplaces: ['business_tower', 'skyscraper', 'office'] },
  { id: 'engineer', task: 'assemble', skill: 'production', basePay: 220, minLevel: 6, workplaces: ['factory', 'construction_center'], theme: 'machine' },
  { id: 'architect', task: 'sequence', skill: 'architecture', basePay: 240, minLevel: 7, workplaces: ['city_hall', 'construction_center'] },
  { id: 'manager', task: 'schedule', skill: 'management', basePay: 250, minLevel: 8, workplaces: ['bank', 'business_tower', 'skyscraper', 'community_center'] },
  { id: 'project_manager', task: 'schedule', skill: 'urban_development', basePay: 280, minLevel: 10, workplaces: ['city_hall', 'construction_center'] },
];

export const PROFESSION_MAP: ReadonlyMap<string, ProfessionDef> = new Map(PROFESSIONS.map((p) => [p.id, p]));
export function getProfession(id: string): ProfessionDef | undefined {
  return PROFESSION_MAP.get(id);
}
