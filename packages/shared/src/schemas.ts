import { z } from 'zod';
import { CLOTH_COLORS, HAIR_COLORS, SKIN_TONES } from './catalog/items';

const colorIdx = (n: number) => z.number().int().min(0).max(n - 1);
const style = z.string().regex(/^[a-z_]{1,24}$/);

export const AppearanceSchema = z.object({
  skin: colorIdx(SKIN_TONES.length),
  hair: style,
  hairColor: colorIdx(HAIR_COLORS.length),
  top: style,
  topColor: colorIdx(CLOTH_COLORS.length),
  bottom: style,
  bottomColor: colorIdx(CLOTH_COLORS.length),
  shoes: style,
  shoesColor: colorIdx(CLOTH_COLORS.length),
  hat: style,
  hatColor: colorIdx(CLOTH_COLORS.length),
  glasses: style,
  accessory: style,
  accessoryColor: colorIdx(CLOTH_COLORS.length),
});
export type Appearance = z.infer<typeof AppearanceSchema>;

export const DEFAULT_APPEARANCE: Appearance = {
  skin: 1,
  hair: 'short',
  hairColor: 1,
  top: 'tshirt',
  topColor: 7,
  bottom: 'jeans',
  bottomColor: 1,
  shoes: 'sneakers',
  shoesColor: 0,
  hat: 'none',
  hatColor: 2,
  glasses: 'none',
  accessory: 'none',
  accessoryColor: 3,
};

/** Display names: letters (any script), digits, space, _ . -; 3–20 chars; no leading/trailing space. */
export const NAME_REGEX = /^[\p{L}\p{N}](?:[\p{L}\p{N} _.-]{1,18})[\p{L}\p{N}]$/u;
export const PlayerNameSchema = z
  .string()
  .trim()
  .min(3)
  .max(20)
  .regex(NAME_REGEX)
  .refine((s) => !/\s{2,}/.test(s), 'no double spaces');

export const LanguageSchema = z.enum(['en', 'ru']);

export const CreateCharacterSchema = z.object({
  name: PlayerNameSchema,
  appearance: AppearanceSchema,
  language: LanguageSchema,
});

export const SettingsSchema = z.object({
  language: LanguageSchema.optional(),
  privacy: z.enum(['public', 'friends', 'private']).optional(),
  showSupporter: z.boolean().optional(),
  notifications: z
    .object({
      construction: z.boolean(),
      trades: z.boolean(),
      organizations: z.boolean(),
      rewards: z.boolean(),
      seasons: z.boolean(),
      production: z.boolean(),
    })
    .partial()
    .optional(),
  graphics: z.enum(['auto', 'low', 'medium', 'high']).optional(),
  sound: z.boolean().optional(),
  music: z.boolean().optional(),
  reducedMotion: z.boolean().optional(),
  /** Self-declared "I am 16 or older" (not verified). Required on both sides for private chat; stored as a profile column. */
  age16: z.boolean().optional(),
});
export type PlayerSettings = z.infer<typeof SettingsSchema>;

export const TravelModeSchema = z.enum(['walk', 'bicycle', 'scooter', 'bus', 'taxi', 'car', 'truck']);
export type TravelMode = z.infer<typeof TravelModeSchema>;

export const TravelSchema = z.object({
  buildingId: z.number().int().positive().optional(),
  plotId: z.number().int().positive().optional(),
  /** Any open tile of the world (not water, not inside a building). */
  x: z.number().int().min(-4096).max(4096).optional(),
  y: z.number().int().min(-4096).max(4096).optional(),
  mode: TravelModeSchema.default('walk'),
});

export const qty = z.number().int().min(1).max(100_000);
export const money = z.number().int().min(1).max(1_000_000_000);
export const itemId = z.string().regex(/^[a-z0-9_]{2,40}$/);

export const BuySchema = z.object({ itemId, qty: qty.max(999) });
export const SellNpcSchema = z.object({ itemId, qty: qty.max(9999) });
export const UseItemSchema = z.object({ itemId });

export const ChooseProfessionSchema = z.object({ profession: z.string().regex(/^[a-z_]{2,30}$/) });
export const StartShiftSchema = z.object({ buildingId: z.number().int().positive() });
export const ShiftStepSchema = z.object({
  shiftId: z.number().int().positive(),
  step: z.number().int().min(0).max(9),
  answer: z.array(z.number().int().min(0).max(10_000)).max(64),
});
export const CompleteShiftSchema = z.object({
  shiftId: z.number().int().positive(),
  answer: z.array(z.number().int().min(0).max(10_000)).max(64),
});

export const CreateListingSchema = z.object({ itemId, qty, pricePerUnit: money });
export const BuyListingSchema = z.object({ qty });

export const TradeItemsSchema = z.array(z.object({ itemId, qty })).max(12);
export const CreateTradeSchema = z.object({
  toPlayer: z.string().regex(/^[A-Z0-9]{6,10}$/),
  items: TradeItemsSchema,
  pc: z.number().int().min(0).max(1_000_000_000),
});
export const UpdateTradeSchema = z.object({ items: TradeItemsSchema, pc: z.number().int().min(0).max(1_000_000_000) });
export const ConfirmTradeSchema = z.object({ revision: z.number().int().min(0) });

export const TransferSchema = z.object({
  toPlayer: z.string().regex(/^[A-Z0-9]{6,10}$/),
  amount: money,
  memo: z.enum(['gift', 'payment', 'salary', 'loan', 'other']).default('other'),
});
export const SavingsSchema = z.object({ direction: z.enum(['deposit', 'withdraw']), amount: money });

export const OrgTypeSchema = z.enum([
  'company',
  'shop',
  'factory',
  'farm',
  'construction',
  'transport',
  'bank',
  'tech',
  'community',
  'club',
]);
export const LogoSchema = z.object({
  shape: z.number().int().min(0).max(5),
  color: z.number().int().min(0).max(13),
  symbol: z.number().int().min(0).max(11),
});
/** Public profile limits: a one-line pitch and a longer "about us" shown to job seekers and visitors. */
export const ORG_TAGLINE_MAX = 80;
export const ORG_ABOUT_MAX = 1000;
export const ORG_HIRING_MAX = 6;
/** Where an organization lives: a new building on a free plot (the nearest one, or the plot chosen) or a building the founder owns. */
export const OrgHqSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('new'), plotId: z.number().int().positive().optional() }),
  z.object({ kind: z.literal('building'), buildingId: z.number().int().positive() }),
]);
export type OrgHq = z.infer<typeof OrgHqSchema>;
export const CreateOrgSchema = z.object({
  hq: OrgHqSchema.default({ kind: 'new' }),
  name: PlayerNameSchema,
  type: OrgTypeSchema,
  tagline: z.string().max(ORG_TAGLINE_MAX * 2).default(''),
  description: z.string().max(ORG_ABOUT_MAX * 2).default(''),
  logo: LogoSchema,
});
export const OrgProfileSchema = z.object({
  tagline: z.string().max(ORG_TAGLINE_MAX * 2).optional(),
  description: z.string().max(ORG_ABOUT_MAX * 2).optional(),
  recruiting: z.boolean().optional(),
  hiring: z.array(z.string().regex(/^[a-z_]{2,24}$/)).max(ORG_HIRING_MAX).optional(),
  logo: LogoSchema.optional(),
});
export type OrgProfileInput = z.infer<typeof OrgProfileSchema>;
export const ORG_PERMISSIONS = [
  'manage_org',
  'manage_members',
  'manage_roles',
  'spend_funds',
  'manage_assets',
  'manage_projects',
  'invite',
  'contribute',
] as const;
export type OrgPermission = (typeof ORG_PERMISSIONS)[number];
export const OrgRoleSchema = z.object({
  name: z.string().trim().min(2).max(24),
  permissions: z.array(z.enum(ORG_PERMISSIONS)).max(ORG_PERMISSIONS.length),
  rank: z.number().int().min(1).max(90),
});
export const OrgInviteSchema = z.object({ player: z.string().regex(/^[A-Z0-9]{6,10}$/) });
export const OrgMemberRoleSchema = z.object({ roleId: z.number().int().positive() });
export const OrgFundsSchema = z.object({ amount: money });
export const OrgItemsSchema = z.object({ itemId, qty });

export const BuyPlotSchema = z.object({ forOrg: z.boolean().default(false) });
export const StartConstructionSchema = z.object({
  plotId: z.number().int().positive(),
  buildingType: z.string().regex(/^[a-z_]{2,30}$/),
  variant: z.number().int().min(0).max(7).default(0),
  name: z.string().trim().max(32).optional(),
});
export const ContributeSchema = z.object({
  pc: z.number().int().min(0).max(1_000_000_000).default(0),
  items: z.array(z.object({ itemId, qty })).max(10).default([]),
  fromOrg: z.boolean().default(false),
});
export const ExpansionSchema = z.object({ cx: z.number().int().min(-999).max(999), cy: z.number().int().min(-999).max(999) });

export const StartProductionSchema = z.object({ recipeId: z.string().regex(/^[a-z_]{2,30}$/), cycles: z.number().int().min(1).max(500) });

export const CoatSchema = z.object({
  shape: z.number().int().min(0).max(4),
  primary: z.number().int().min(0).max(13),
  secondary: z.number().int().min(0).max(13),
  symbol: z.number().int().min(0).max(11),
});
export const FoundCitySchema = z.object({
  name: PlayerNameSchema,
  cx: z.number().int(),
  cy: z.number().int(),
  coat: CoatSchema,
  description: z.string().trim().max(280).default(''),
});
export const CityTaxSchema = z.object({ taxBp: z.number().int().min(0).max(1000) });

export const InteriorItemSchema = z.object({
  itemId,
  x: z.number().int().min(0).max(11),
  y: z.number().int().min(0).max(11),
  r: z.number().int().min(0).max(3).default(0),
});
export const InteriorSchema = z.object({
  wall: z.number().int().min(0).max(13),
  floor: z.number().int().min(0).max(7),
  light: z.number().int().min(0).max(3).default(1),
  items: z.array(InteriorItemSchema).max(60),
  visibility: z.enum(['private', 'friends', 'public']).default('private'),
});
export type InteriorData = z.infer<typeof InteriorSchema>;

export const FriendRequestSchema = z.object({ player: z.string().regex(/^[A-Z0-9]{6,10}$/) });
export const ReportSchema = z.object({
  targetType: z.enum(['player', 'organization', 'city', 'listing', 'building']),
  targetId: z.string().max(40),
  reason: z.enum(['name', 'description', 'fraud', 'harassment', 'cheating', 'inappropriate', 'other']),
  details: z.string().trim().max(500).default(''),
});
export const ChatSendSchema = z.object({ text: z.string().max(2000) });
export const ChatReportSchema = z.object({
  reason: z.enum(['harassment', 'inappropriate', 'fraud', 'other']),
  details: z.string().trim().max(500).default(''),
});
export const AppealSchema = z.object({ actionId: z.number().int().positive(), text: z.string().trim().min(10).max(1000) });

export const ContractDeliverSchema = z.object({ qty });
export const ChampionshipSubmitSchema = z.object({ answer: z.array(z.number().int().min(0).max(10_000)).max(64) });
export const ShopOrderSchema = z.object({ productId: z.string().regex(/^[a-z0-9_]{2,40}$/) });

export const PageQuerySchema = z.object({
  cursor: z.coerce.number().int().min(0).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});
