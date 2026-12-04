/** Response shapes shared by the API and the web client. */
import type { Appearance, PlayerSettings, TravelMode } from './schemas';
import type { ChunkStatus } from './tiles';
import type { FeatureFlag } from './config';
import type { TaskKind } from './catalog/professions';

export interface WalletDTO {
  balance: number;
  savings: number;
}

export interface TripDTO {
  id: number;
  mode: TravelMode;
  /** Waypoints in world tile coordinates (corners only). */
  path: [number, number][];
  departAt: number;
  arriveAt: number;
  toBuildingId: number | null;
}

export interface MeDTO {
  user: { id: number; isAdmin: boolean; status: string };
  profile: ProfileDTO | null;
  wallet: WalletDTO | null;
  settings: PlayerSettings;
  trip: TripDTO | null;
  flags: Record<FeatureFlag, boolean>;
  /** Travel is instant (teleport) when true. */
  teleport: boolean;
  serverTime: number;
  unreadNotifications: number;
  pendingRewards: number;
  /** Private chats with unread messages. */
  unreadChats: number;
}

export interface ProfileDTO {
  publicId: string;
  name: string;
  level: number;
  xp: number;
  xpForNext: number;
  xpForCurrent: number;
  energy: number;
  energyMax: number;
  energyRegenSeconds: number;
  energyFullAt: number;
  profession: string | null;
  professionLevel: number;
  cityId: number | null;
  orgId: number | null;
  title: string | null;
  appearance: Appearance;
  location: { x: number; y: number; buildingId: number | null };
  homeBuildingId: number | null;
  onboardingStep: number;
  vipUntil: number | null;
  /** Active paid boosts: kind → end time (server ms). */
  boosts: Partial<Record<'xp' | 'pay' | 'build', number>>;
  /** Unused founder credits (found an organization without the fee, with starting capital). */
  founderCredits: number;
  supporter: boolean;
  createdAt: number;
}

export interface PublicProfileDTO {
  publicId: string;
  name: string;
  level: number;
  title: string | null;
  profession: string | null;
  appearance: Appearance;
  city: { id: number; name: string } | null;
  org: { id: number; name: string } | null;
  achievements: string[];
  badges: string[];
  supporter: boolean;
  createdAt: number;
  friendship: 'none' | 'pending_out' | 'pending_in' | 'friends' | 'blocked' | 'self';
  hidden: boolean;
}

export interface BuildingDTO {
  id: number;
  type: string;
  x: number;
  y: number;
  w: number;
  d: number;
  variant: number;
  level: number;
  status: 'construction' | 'active' | 'closed';
  name: string | null;
  owner: { type: 'system' | 'user' | 'org' | 'city'; id: number; name: string | null };
  plotId: number | null;
  buildCompleteAt: number | null;
  /** Progress 0..1 while under construction (funding + build time). */
  progress?: number;
  projectId?: number | null;
  /** Headquarters of the owning organization. */
  hq?: boolean;
}

export interface PlotDTO {
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
  price: number;
  status: 'available' | 'owned';
  cityId: number | null;
  owner: { type: 'user' | 'org' | 'city'; id: number; name: string | null } | null;
  buildingId: number | null;
}

export interface ChunkDTO {
  cx: number;
  cy: number;
  status: ChunkStatus;
  cityId: number | null;
  version: number;
  buildings: BuildingDTO[];
  plots: PlotDTO[];
}

export interface ChunkMetaDTO {
  cx: number;
  cy: number;
  status: ChunkStatus;
  cityId: number | null;
  version: number;
  projectId: number | null;
}

export interface CityDTO {
  id: number;
  name: string;
  coat: { shape: number; primary: number; secondary: number; symbol: number };
  founderName: string | null;
  mayorName: string | null;
  taxBp: number;
  population: number;
  chunks: number;
  createdAt: number;
  description: string;
  treasury?: number;
  isSystem: boolean;
}

export interface WorldMetaDTO {
  seed: number;
  generatorVersion: number;
  epoch: number;
  dayLengthMs: number;
  version: number;
  chunks: ChunkMetaDTO[];
  cities: CityDTO[];
  serverTime: number;
}

export interface PresenceDTO {
  publicId: string;
  name: string;
  appearance: Appearance;
  x: number;
  y: number;
  trip: TripDTO | null;
}

export interface InventoryItemDTO {
  itemId: string;
  qty: number;
  provenance: string;
}

export interface LedgerRowDTO {
  id: number;
  type: string;
  amount: number;
  direction: 'in' | 'out';
  counterparty: string | null;
  memo: string | null;
  createdAt: number;
}

export interface ShiftTaskDTO {
  shiftId: number;
  kind: TaskKind;
  seed: number;
  /** Task payload generated from the seed (same on client and server). */
  payload: unknown;
  minCompleteAt: number;
  expiresAt: number;
  profession: string;
  buildingId: number;
  /** Mission shifts (Update 3.0): template id, the generated mission and step scores (permille) so far. */
  template?: string | null;
  mission?: unknown;
  progress?: number[];
}

export interface ListingDTO {
  id: number;
  itemId: string;
  qty: number;
  pricePerUnit: number;
  seller: { publicId: string | null; name: string; type: 'user' | 'org' };
  createdAt: number;
  expiresAt: number;
  mine: boolean;
}

export interface TradeDTO {
  id: number;
  status: string;
  revision: number;
  from: { publicId: string; name: string; confirmed: boolean; items: { itemId: string; qty: number }[]; pc: number };
  to: { publicId: string; name: string; confirmed: boolean; items: { itemId: string; qty: number }[]; pc: number };
  mine: 'from' | 'to';
  createdAt: number;
  updatedAt: number;
  expiresAt: number;
}

export interface OrgDTO {
  id: number;
  name: string;
  type: string;
  /** One-line pitch shown in lists and on building cards. */
  tagline: string;
  /** "About us", up to 1000 characters, multi-line. Empty while hidden by moderation. */
  description: string;
  /** Open to applications. */
  recruiting: boolean;
  /** Professions the organization is looking for. */
  hiring: string[];
  /** The profile was hidden by a moderator (visible to the organization only as a notice). */
  aboutHidden: boolean;
  logo: { shape: number; color: number; symbol: number };
  ownerName: string;
  members: number;
  reputation: number;
  createdAt: number;
  cityId: number | null;
  /** The organization's headquarters building (null for organizations founded before HQs existed). */
  hq: { buildingId: number; x: number; y: number; type: string } | null;
}

export interface ProjectDTO {
  id: number;
  kind: 'building' | 'expansion' | 'city_project';
  status: 'funding' | 'building' | 'completed' | 'cancelled';
  title: string;
  buildingType: string | null;
  buildingId: number | null;
  target: { cx: number; cy: number } | null;
  owner: { type: string; id: number; name: string | null };
  requirements: { resource: string; required: number; contributed: number }[];
  buildSeconds: number;
  completeAt: number | null;
  createdAt: number;
  contributors: { name: string; publicId: string | null; value: number }[];
  myContribution: number;
}

export interface RankingEntryDTO {
  rank: number;
  subjectType: 'user' | 'org' | 'city';
  subjectId: number;
  publicId: string | null;
  name: string;
  points: number;
  appearance?: Appearance;
  title?: string | null;
}

export interface NotificationDTO {
  id: number;
  kind: string;
  payload: Record<string, unknown>;
  read: boolean;
  createdAt: number;
}

/** Private chat (16+ self-declared on both sides). Only public ids, in-game names and looks are exposed. */
export interface ChatPeerDTO {
  publicId: string;
  name: string;
  level: number;
  appearance: Appearance | null;
}

export interface ChatMessageDTO {
  id: number;
  mine: boolean;
  /** Empty when a moderator hid the message. */
  text: string;
  hidden: boolean;
  at: number;
}

export interface ChatThreadDTO {
  peer: ChatPeerDTO;
  last: { text: string; mine: boolean; hidden: boolean; at: number } | null;
  unread: number;
}

/** Why the viewer cannot write in a conversation right now (null = can write). */
export type ChatBlockReason = 'age_self' | 'age_other' | 'blocked_by_you' | 'unavailable' | 'restricted' | null;

export interface ChatConversationDTO {
  peer: ChatPeerDTO;
  friends: boolean;
  canWrite: boolean;
  reason: ChatBlockReason;
  messages: ChatMessageDTO[];
  /** Pass the first message id as `before` to load older ones. */
  hasMore: boolean;
}

export interface Paged<T> {
  items: T[];
  nextCursor: number | null;
}
