-- PARALLEL — initial schema (Cloudflare D1 / SQLite).
-- Conventions: integer ms timestamps (UTC), integer money (PC), JSON as TEXT.
-- Atomicity: every multi-row mutation runs as one D1 batch (= transaction). Race guards use
-- CHECK constraints, UNIQUE keys and `assert_v` (raises PARALLEL_ASSERT to roll the batch back).

PRAGMA foreign_keys = ON;

CREATE VIEW assert_v AS SELECT 1 AS ok;
CREATE TRIGGER assert_tr INSTEAD OF INSERT ON assert_v
WHEN NEW.ok IS NOT 1
BEGIN
  SELECT RAISE(ABORT, 'PARALLEL_ASSERT');
END;

-- ===================== Users & sessions =====================
CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  telegram_id TEXT NOT NULL UNIQUE,
  username TEXT,
  first_name TEXT,
  language_code TEXT,
  is_premium INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'restricted', 'banned')),
  restricted_until INTEGER,
  session_epoch INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
);

CREATE TABLE sessions (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'telegram',
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  user_agent TEXT
);
CREATE INDEX idx_sessions_user ON sessions(user_id, created_at);

-- One-time admin login codes (hash only).
CREATE TABLE admin_login_codes (
  code_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  used_at INTEGER
);

-- ===================== Player =====================
CREATE TABLE player_profiles (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  public_id TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  name_lower TEXT NOT NULL UNIQUE,
  level INTEGER NOT NULL DEFAULT 1,
  xp INTEGER NOT NULL DEFAULT 0 CHECK (xp >= 0),
  energy INTEGER NOT NULL DEFAULT 100 CHECK (energy >= 0),
  energy_updated_at INTEGER NOT NULL,
  food_day TEXT,
  food_energy INTEGER NOT NULL DEFAULT 0,
  profession TEXT,
  profession_changed_at INTEGER,
  city_id INTEGER,
  org_id INTEGER,
  title TEXT,
  home_building_id INTEGER,
  onboarding_step INTEGER NOT NULL DEFAULT 0,
  pos_x INTEGER NOT NULL,
  pos_y INTEGER NOT NULL,
  location_building_id INTEGER,
  vip_until INTEGER,
  supporter INTEGER NOT NULL DEFAULT 0,
  tainted_period TEXT,
  last_active_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_profiles_presence ON player_profiles(last_active_at);
CREATE INDEX idx_profiles_city ON player_profiles(city_id);

CREATE TABLE player_settings (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  data TEXT NOT NULL DEFAULT '{}',
  updated_at INTEGER NOT NULL
);

CREATE TABLE character_appearance (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE saved_outfits (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  data TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_outfits_user ON saved_outfits(user_id);

CREATE TABLE player_skills (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  skill TEXT NOT NULL,
  xp INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, skill)
);

CREATE TABLE player_professions (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  profession TEXT NOT NULL,
  xp INTEGER NOT NULL DEFAULT 0,
  shifts INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, profession)
);

CREATE TABLE player_achievements (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  achievement_id TEXT NOT NULL,
  unlocked_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, achievement_id)
);

-- Per-day action counters: daily caps, diminishing returns, abuse limits.
CREATE TABLE action_counters (
  user_id INTEGER NOT NULL,
  day TEXT NOT NULL,
  action TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day, action)
);

-- ===================== Money (double-entry ledger) =====================
CREATE TABLE wallets (
  id INTEGER PRIMARY KEY,
  owner_type TEXT NOT NULL CHECK (owner_type IN ('user', 'org', 'city', 'system')),
  owner_id INTEGER NOT NULL,
  kind TEXT NOT NULL DEFAULT 'main',
  balance INTEGER NOT NULL DEFAULT 0,
  tainted_period TEXT,
  updated_at INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  UNIQUE (owner_type, owner_id, kind),
  CHECK (balance >= 0 OR (owner_type = 'system' AND kind = 'mint'))
);

-- Each transaction is one balanced double entry: debit from_wallet, credit to_wallet.
-- Invariant: SUM(wallets.balance) = 0 (the mint wallet is negative by the total money supply).
CREATE TABLE ledger_transactions (
  id INTEGER PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  group_key TEXT,
  type TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  from_wallet INTEGER NOT NULL REFERENCES wallets(id),
  to_wallet INTEGER NOT NULL REFERENCES wallets(id),
  initiator_user_id INTEGER,
  ref_type TEXT,
  ref_id TEXT,
  memo TEXT,
  provenance TEXT NOT NULL DEFAULT 'earned' CHECK (provenance IN ('earned', 'purchased', 'reward', 'system', 'mixed')),
  status TEXT NOT NULL DEFAULT 'committed',
  created_at INTEGER NOT NULL,
  CHECK (from_wallet <> to_wallet)
);
CREATE INDEX idx_ledger_from ON ledger_transactions(from_wallet, id);
CREATE INDEX idx_ledger_to ON ledger_transactions(to_wallet, id);
CREATE INDEX idx_ledger_type_time ON ledger_transactions(type, created_at);
CREATE INDEX idx_ledger_group ON ledger_transactions(group_key);

-- Two entries per transaction, derived (saves 2 writes per money move on the free tier).
CREATE VIEW ledger_entries AS
  SELECT id AS tx_id, from_wallet AS wallet_id, -amount AS delta, created_at FROM ledger_transactions
  UNION ALL
  SELECT id AS tx_id, to_wallet AS wallet_id, amount AS delta, created_at FROM ledger_transactions;

-- ===================== Items =====================
CREATE TABLE inventory (
  id INTEGER PRIMARY KEY,
  owner_type TEXT NOT NULL CHECK (owner_type IN ('user', 'org', 'listing', 'project', 'trade', 'system')),
  owner_id INTEGER NOT NULL,
  item_id TEXT NOT NULL,
  qty INTEGER NOT NULL CHECK (qty >= 0),
  provenance TEXT NOT NULL DEFAULT 'earned',
  updated_at INTEGER NOT NULL DEFAULT 0,
  UNIQUE (owner_type, owner_id, item_id)
);
CREATE INDEX idx_inventory_item ON inventory(item_id);

-- Unique serialized collectibles (rewards); stackables live in `inventory`.
CREATE TABLE items (
  id INTEGER PRIMARY KEY,
  item_id TEXT NOT NULL,
  serial INTEGER NOT NULL,
  owner_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  provenance TEXT NOT NULL DEFAULT 'reward',
  source TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE (item_id, serial)
);

-- ===================== World =====================
CREATE TABLE world_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  version INTEGER NOT NULL DEFAULT 0,
  seed INTEGER NOT NULL,
  generator_version INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE world_chunks (
  cx INTEGER NOT NULL,
  cy INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('wild', 'developing', 'developed')),
  city_id INTEGER,
  biome TEXT,
  version INTEGER NOT NULL DEFAULT 0,
  project_id INTEGER,
  developed_at INTEGER,
  PRIMARY KEY (cx, cy)
);
CREATE INDEX idx_chunks_city ON world_chunks(city_id);

-- Append-only change log for delta sync: clients poll `world_version > cursor`.
CREATE TABLE chunk_changes (
  id INTEGER PRIMARY KEY,
  world_version INTEGER NOT NULL,
  cx INTEGER NOT NULL,
  cy INTEGER NOT NULL,
  kind TEXT NOT NULL,
  ref TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_chunk_changes_version ON chunk_changes(world_version);

CREATE TABLE world_events (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  city_id INTEGER,
  starts_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL,
  data TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_world_events_time ON world_events(ends_at);

-- ===================== Cities =====================
CREATE TABLE cities (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  name_lower TEXT NOT NULL UNIQUE,
  is_system INTEGER NOT NULL DEFAULT 0,
  founder_user_id INTEGER,
  mayor_user_id INTEGER,
  coat TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  tax_bp INTEGER NOT NULL DEFAULT 500 CHECK (tax_bp BETWEEN 0 AND 1000),
  population INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  center_cx INTEGER NOT NULL,
  center_cy INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE city_members (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  city_id INTEGER NOT NULL REFERENCES cities(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'citizen' CHECK (role IN ('citizen', 'council', 'mayor')),
  joined_at INTEGER NOT NULL
);
CREATE INDEX idx_city_members_city ON city_members(city_id);

CREATE TABLE city_history (
  id INTEGER PRIMARY KEY,
  city_id INTEGER NOT NULL REFERENCES cities(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  data TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_city_history ON city_history(city_id, id);

-- ===================== Land & buildings =====================
CREATE TABLE land_plots (
  id INTEGER PRIMARY KEY,
  cx INTEGER NOT NULL,
  cy INTEGER NOT NULL,
  x INTEGER NOT NULL,
  y INTEGER NOT NULL,
  w INTEGER NOT NULL DEFAULT 4,
  h INTEGER NOT NULL DEFAULT 4,
  city_id INTEGER,
  status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'owned')),
  owner_type TEXT CHECK (owner_type IN ('user', 'org', 'city')),
  owner_id INTEGER,
  price INTEGER NOT NULL CHECK (price >= 0),
  acquired_at INTEGER,
  created_at INTEGER NOT NULL,
  UNIQUE (x, y),
  CHECK ((status = 'available' AND owner_id IS NULL) OR (status = 'owned' AND owner_id IS NOT NULL))
);
CREATE INDEX idx_plots_chunk ON land_plots(cx, cy);
CREATE INDEX idx_plots_owner ON land_plots(owner_type, owner_id);

CREATE TABLE buildings (
  id INTEGER PRIMARY KEY,
  type TEXT NOT NULL,
  x INTEGER NOT NULL,
  y INTEGER NOT NULL,
  w INTEGER NOT NULL,
  d INTEGER NOT NULL,
  cx INTEGER NOT NULL,
  cy INTEGER NOT NULL,
  plot_id INTEGER UNIQUE REFERENCES land_plots(id),
  owner_type TEXT NOT NULL CHECK (owner_type IN ('system', 'user', 'org', 'city')),
  owner_id INTEGER NOT NULL DEFAULT 0,
  city_id INTEGER,
  name TEXT,
  variant INTEGER NOT NULL DEFAULT 0,
  level INTEGER NOT NULL DEFAULT 1 CHECK (level BETWEEN 1 AND 5),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('construction', 'active', 'closed')),
  project_id INTEGER,
  income_collected_at INTEGER,
  build_complete_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (x, y)
);
CREATE INDEX idx_buildings_chunk ON buildings(cx, cy);
CREATE INDEX idx_buildings_owner ON buildings(owner_type, owner_id);
CREATE INDEX idx_buildings_type ON buildings(type);

CREATE TABLE interiors (
  id INTEGER PRIMARY KEY,
  owner_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  slot INTEGER NOT NULL DEFAULT 0,
  building_id INTEGER,
  data TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('private', 'friends', 'public')),
  updated_at INTEGER NOT NULL,
  UNIQUE (owner_user_id, slot)
);

-- ===================== Construction & joint projects =====================
CREATE TABLE construction_projects (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('building', 'expansion', 'city_project')),
  status TEXT NOT NULL DEFAULT 'funding' CHECK (status IN ('funding', 'building', 'completed', 'cancelled')),
  title TEXT NOT NULL,
  owner_type TEXT NOT NULL CHECK (owner_type IN ('user', 'org', 'city', 'system')),
  owner_id INTEGER NOT NULL,
  created_by INTEGER NOT NULL,
  building_id INTEGER,
  building_type TEXT,
  target_cx INTEGER,
  target_cy INTEGER,
  city_id INTEGER,
  build_seconds INTEGER NOT NULL,
  build_started_at INTEGER,
  complete_at INTEGER,
  completed_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_projects_status ON construction_projects(status, kind);
CREATE INDEX idx_projects_due ON construction_projects(status, complete_at);
CREATE UNIQUE INDEX uq_expansion_target ON construction_projects(target_cx, target_cy) WHERE kind = 'expansion' AND status IN ('funding', 'building');

-- resource = 'pc' or item id. CHECK prevents over-contribution under races.
CREATE TABLE project_requirements (
  project_id INTEGER NOT NULL REFERENCES construction_projects(id) ON DELETE CASCADE,
  resource TEXT NOT NULL,
  required INTEGER NOT NULL CHECK (required > 0),
  contributed INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (project_id, resource),
  CHECK (contributed >= 0 AND contributed <= required)
);

CREATE TABLE construction_contributions (
  id INTEGER PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES construction_projects(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL,
  org_id INTEGER,
  resource TEXT NOT NULL,
  qty INTEGER NOT NULL CHECK (qty > 0),
  value INTEGER NOT NULL CHECK (value >= 0),
  idempotency_key TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_contrib_project ON construction_contributions(project_id, user_id);

-- ===================== Travel =====================
CREATE TABLE player_trips (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mode TEXT NOT NULL,
  path TEXT NOT NULL,
  to_building_id INTEGER,
  to_x INTEGER NOT NULL,
  to_y INTEGER NOT NULL,
  depart_at INTEGER NOT NULL,
  arrive_at INTEGER NOT NULL,
  fare INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'arrived', 'cancelled'))
);
CREATE INDEX idx_trips_user ON player_trips(user_id, id);
CREATE UNIQUE INDEX uq_trip_active ON player_trips(user_id) WHERE status = 'active';

CREATE TABLE vehicles (
  id INTEGER PRIMARY KEY,
  owner_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL,
  color INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

-- ===================== Work =====================
CREATE TABLE job_shifts (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  profession TEXT NOT NULL,
  building_id INTEGER NOT NULL,
  task_kind TEXT NOT NULL,
  seed INTEGER NOT NULL,
  difficulty INTEGER NOT NULL DEFAULT 1,
  started_at INTEGER NOT NULL,
  min_complete_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'expired', 'abandoned')),
  score_pm INTEGER,
  pay INTEGER,
  completed_at INTEGER
);
CREATE UNIQUE INDEX uq_shift_active ON job_shifts(user_id) WHERE status = 'active';
CREATE INDEX idx_shifts_user ON job_shifts(user_id, id);

CREATE TABLE contracts (
  id INTEGER PRIMARY KEY,
  issuer_type TEXT NOT NULL CHECK (issuer_type IN ('npc', 'user', 'org', 'city')),
  issuer_id INTEGER NOT NULL DEFAULT 0,
  day TEXT,
  slot INTEGER,
  item_id TEXT NOT NULL,
  qty_required INTEGER NOT NULL CHECK (qty_required > 0),
  qty_delivered INTEGER NOT NULL DEFAULT 0,
  reward_per_unit INTEGER NOT NULL CHECK (reward_per_unit > 0),
  xp_per_unit INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'filled', 'expired', 'cancelled')),
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  CHECK (qty_delivered >= 0 AND qty_delivered <= qty_required),
  UNIQUE (issuer_type, day, slot)
);
CREATE INDEX idx_contracts_status ON contracts(status, expires_at);

CREATE TABLE contract_contributions (
  id INTEGER PRIMARY KEY,
  contract_id INTEGER NOT NULL REFERENCES contracts(id),
  user_id INTEGER NOT NULL,
  qty INTEGER NOT NULL CHECK (qty > 0),
  payout INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_contract_contrib ON contract_contributions(contract_id);

-- ===================== Production =====================
CREATE TABLE production_batches (
  id INTEGER PRIMARY KEY,
  building_id INTEGER NOT NULL REFERENCES buildings(id),
  recipe_id TEXT NOT NULL,
  cycles INTEGER NOT NULL CHECK (cycles > 0),
  outputs TEXT NOT NULL,
  owner_type TEXT NOT NULL,
  owner_id INTEGER NOT NULL,
  started_by INTEGER NOT NULL,
  started_at INTEGER NOT NULL,
  complete_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'collected')),
  notified INTEGER NOT NULL DEFAULT 0,
  collected_at INTEGER
);
CREATE INDEX idx_batches_due ON production_batches(status, notified, complete_at);
CREATE UNIQUE INDEX uq_batch_running ON production_batches(building_id) WHERE status = 'running';

-- ===================== Organizations (RBAC) =====================
CREATE TABLE organizations (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  name_lower TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  logo TEXT NOT NULL,
  owner_user_id INTEGER NOT NULL REFERENCES users(id),
  city_id INTEGER,
  reputation INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'dissolved')),
  created_at INTEGER NOT NULL
);

CREATE TABLE organization_roles (
  id INTEGER PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  permissions TEXT NOT NULL DEFAULT '[]',
  rank INTEGER NOT NULL,
  is_system INTEGER NOT NULL DEFAULT 0,
  UNIQUE (org_id, name)
);

CREATE TABLE organization_members (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  org_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  role_id INTEGER NOT NULL REFERENCES organization_roles(id),
  joined_at INTEGER NOT NULL
);
CREATE INDEX idx_org_members ON organization_members(org_id);

CREATE TABLE organization_invites (
  id INTEGER PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('invite', 'application')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'cancelled')),
  created_by INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX uq_org_invite_pending ON organization_invites(org_id, user_id) WHERE status = 'pending';

CREATE TABLE organization_log (
  id INTEGER PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  actor_user_id INTEGER,
  action TEXT NOT NULL,
  data TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_org_log ON organization_log(org_id, id);

-- ===================== Market & exchange =====================
CREATE TABLE market_listings (
  id INTEGER PRIMARY KEY,
  seller_type TEXT NOT NULL CHECK (seller_type IN ('user', 'org')),
  seller_id INTEGER NOT NULL,
  seller_user_id INTEGER NOT NULL,
  item_id TEXT NOT NULL,
  qty_total INTEGER NOT NULL CHECK (qty_total > 0),
  qty_remaining INTEGER NOT NULL,
  price_per_unit INTEGER NOT NULL CHECK (price_per_unit > 0),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'sold', 'cancelled', 'expired')),
  provenance TEXT NOT NULL DEFAULT 'earned',
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  closed_at INTEGER,
  CHECK (qty_remaining >= 0 AND qty_remaining <= qty_total)
);
CREATE INDEX idx_listings_item ON market_listings(status, item_id, price_per_unit);
CREATE INDEX idx_listings_seller ON market_listings(seller_type, seller_id, status);

CREATE TABLE market_transactions (
  id INTEGER PRIMARY KEY,
  listing_id INTEGER NOT NULL REFERENCES market_listings(id),
  buyer_user_id INTEGER NOT NULL,
  seller_user_id INTEGER NOT NULL,
  item_id TEXT NOT NULL,
  qty INTEGER NOT NULL,
  price_per_unit INTEGER NOT NULL,
  fee INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_market_tx_item ON market_transactions(item_id, created_at);
CREATE INDEX idx_market_tx_buyer ON market_transactions(buyer_user_id, id);

-- Daily OHLC-style price history (aggregated, cheap to chart).
CREATE TABLE price_history (
  item_id TEXT NOT NULL,
  day TEXT NOT NULL,
  open INTEGER NOT NULL,
  high INTEGER NOT NULL,
  low INTEGER NOT NULL,
  close INTEGER NOT NULL,
  volume INTEGER NOT NULL,
  PRIMARY KEY (item_id, day)
);

-- Commodity exchange: limit orders with reserved assets.
CREATE TABLE exchange_orders (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  item_id TEXT NOT NULL,
  side TEXT NOT NULL CHECK (side IN ('buy', 'sell')),
  price INTEGER NOT NULL CHECK (price > 0),
  qty INTEGER NOT NULL CHECK (qty > 0),
  qty_remaining INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'filled', 'cancelled')),
  created_at INTEGER NOT NULL,
  CHECK (qty_remaining >= 0 AND qty_remaining <= qty)
);
CREATE INDEX idx_exchange_book ON exchange_orders(item_id, side, status, price);
CREATE INDEX idx_exchange_user ON exchange_orders(user_id, status);

-- ===================== Direct trades =====================
CREATE TABLE trade_offers (
  id INTEGER PRIMARY KEY,
  from_user INTEGER NOT NULL REFERENCES users(id),
  to_user INTEGER NOT NULL REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'completed', 'cancelled', 'declined', 'expired')),
  revision INTEGER NOT NULL DEFAULT 0,
  pc_from INTEGER NOT NULL DEFAULT 0 CHECK (pc_from >= 0),
  pc_to INTEGER NOT NULL DEFAULT 0 CHECK (pc_to >= 0),
  from_confirmed INTEGER NOT NULL DEFAULT 0,
  to_confirmed INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  CHECK (from_user <> to_user)
);
CREATE INDEX idx_trades_from ON trade_offers(from_user, status);
CREATE INDEX idx_trades_to ON trade_offers(to_user, status);

CREATE TABLE trade_offer_items (
  offer_id INTEGER NOT NULL REFERENCES trade_offers(id) ON DELETE CASCADE,
  side TEXT NOT NULL CHECK (side IN ('from', 'to')),
  item_id TEXT NOT NULL,
  qty INTEGER NOT NULL CHECK (qty > 0),
  PRIMARY KEY (offer_id, side, item_id)
);

-- ===================== Monetization (Telegram Stars) =====================
CREATE TABLE shop_products (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  price_stars INTEGER NOT NULL CHECK (price_stars > 0),
  contents TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 0,
  limits TEXT NOT NULL DEFAULT '{}',
  refundable INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE shop_price_history (
  id INTEGER PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES shop_products(id),
  price_stars INTEGER NOT NULL,
  changed_by INTEGER,
  changed_at INTEGER NOT NULL
);

CREATE TABLE shop_orders (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  product_id TEXT NOT NULL REFERENCES shop_products(id),
  price_stars INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'created' CHECK (status IN ('created', 'paid', 'fulfilled', 'refunded', 'failed')),
  created_at INTEGER NOT NULL,
  paid_at INTEGER,
  fulfilled_at INTEGER
);
CREATE INDEX idx_orders_user ON shop_orders(user_id, created_at);

CREATE TABLE payments (
  id INTEGER PRIMARY KEY,
  order_id TEXT NOT NULL UNIQUE REFERENCES shop_orders(id),
  user_id INTEGER NOT NULL,
  telegram_charge_id TEXT NOT NULL UNIQUE,
  provider_charge_id TEXT,
  amount INTEGER NOT NULL,
  currency TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE payment_events (
  id INTEGER PRIMARY KEY,
  update_id INTEGER UNIQUE,
  kind TEXT NOT NULL,
  payload TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE refunds (
  id INTEGER PRIMARY KEY,
  payment_id INTEGER NOT NULL UNIQUE REFERENCES payments(id),
  status TEXT NOT NULL CHECK (status IN ('requested', 'completed', 'rejected', 'failed')),
  reason TEXT,
  admin_user_id INTEGER,
  created_at INTEGER NOT NULL,
  processed_at INTEGER
);

CREATE TABLE premium_entitlements (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL,
  starts_at INTEGER NOT NULL,
  ends_at INTEGER,
  source_order_id TEXT,
  revoked_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_entitlements_user ON premium_entitlements(user_id);

-- ===================== Social =====================
CREATE TABLE friendships (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  friend_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('pending_out', 'pending_in', 'accepted', 'blocked')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, friend_id),
  CHECK (user_id <> friend_id)
);
CREATE INDEX idx_friends_friend ON friendships(friend_id);

CREATE TABLE notifications (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  payload TEXT NOT NULL DEFAULT '{}',
  read_at INTEGER,
  telegram_sent INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_notifications_user ON notifications(user_id, id);
CREATE INDEX idx_notifications_unsent ON notifications(telegram_sent, id);

-- ===================== Seasons, rankings, rewards =====================
CREATE TABLE seasons (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL,
  starts_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'active', 'ended')),
  data TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);

CREATE TABLE season_events (
  id INTEGER PRIMARY KEY,
  season_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  starts_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL,
  data TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX idx_season_events ON season_events(season_id, starts_at);

CREATE TABLE season_progress (
  season_id TEXT NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  points INTEGER NOT NULL DEFAULT 0,
  claimed_tiers INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (season_id, user_id)
);
CREATE INDEX idx_season_points ON season_progress(season_id, points DESC);

CREATE TABLE ranking_periods (
  id TEXT PRIMARY KEY,
  starts_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closing', 'closed')),
  closed_at INTEGER,
  anomalies INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE ranking_scores (
  period_id TEXT NOT NULL,
  category TEXT NOT NULL,
  subject_type TEXT NOT NULL CHECK (subject_type IN ('user', 'org', 'city')),
  subject_id INTEGER NOT NULL,
  points INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (period_id, category, subject_type, subject_id)
);
CREATE INDEX idx_ranking_board ON ranking_scores(period_id, category, points DESC);

CREATE TABLE ranking_snapshots (
  period_id TEXT NOT NULL,
  category TEXT NOT NULL,
  rank INTEGER NOT NULL,
  subject_type TEXT NOT NULL,
  subject_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  points INTEGER NOT NULL,
  flagged INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (period_id, category, rank)
);

CREATE TABLE ranking_rewards (
  category TEXT PRIMARY KEY,
  bands TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by INTEGER
);

CREATE TABLE reward_claims (
  id INTEGER PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  source_type TEXT NOT NULL CHECK (source_type IN ('ranking', 'season', 'achievement', 'championship', 'admin', 'event')),
  source_ref TEXT,
  period_id TEXT,
  category TEXT,
  rank INTEGER,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reward_type TEXT NOT NULL CHECK (reward_type IN ('virtual', 'real')),
  content TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'granted', 'review', 'delivered', 'rejected')),
  history TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL,
  granted_at INTEGER
);
CREATE INDEX idx_rewards_user ON reward_claims(user_id, status);

CREATE TABLE championships (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  kind TEXT NOT NULL,
  seed INTEGER NOT NULL,
  rules TEXT NOT NULL DEFAULT '{}',
  starts_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'active', 'judging', 'finished', 'cancelled')),
  prize_id INTEGER,
  created_by INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE championship_entries (
  championship_id INTEGER NOT NULL REFERENCES championships(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  score INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0,
  best_answer TEXT,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (championship_id, user_id)
);
CREATE INDEX idx_champ_board ON championship_entries(championship_id, score DESC, updated_at);

CREATE TABLE championship_results (
  championship_id INTEGER NOT NULL REFERENCES championships(id) ON DELETE CASCADE,
  rank INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  score INTEGER NOT NULL,
  verified INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (championship_id, rank)
);

CREATE TABLE sponsored_prizes (
  id INTEGER PRIMARY KEY,
  sponsor TEXT NOT NULL,
  description TEXT NOT NULL,
  kind TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  funded INTEGER NOT NULL DEFAULT 0,
  terms TEXT NOT NULL DEFAULT '',
  regions TEXT NOT NULL DEFAULT '[]',
  min_age INTEGER NOT NULL DEFAULT 18,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'active', 'closed')),
  created_by INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE prize_deliveries (
  id INTEGER PRIMARY KEY,
  prize_id INTEGER NOT NULL REFERENCES sponsored_prizes(id),
  claim_id INTEGER NOT NULL UNIQUE REFERENCES reward_claims(id),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'delivered', 'failed')),
  notes TEXT,
  updated_by INTEGER,
  updated_at INTEGER NOT NULL
);

-- ===================== Moderation & admin =====================
CREATE TABLE reports (
  id INTEGER PRIMARY KEY,
  reporter_id INTEGER NOT NULL REFERENCES users(id),
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed')),
  resolved_by INTEGER,
  resolved_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_reports_status ON reports(status, id);

CREATE TABLE moderation_actions (
  id INTEGER PRIMARY KEY,
  admin_user_id INTEGER NOT NULL,
  target_user_id INTEGER NOT NULL REFERENCES users(id),
  action TEXT NOT NULL CHECK (action IN ('warn', 'restrict', 'ban', 'unban', 'rename', 'flag_ranking', 'clear_flag')),
  reason TEXT NOT NULL,
  until INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_mod_target ON moderation_actions(target_user_id, id);

CREATE TABLE appeals (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  action_id INTEGER NOT NULL REFERENCES moderation_actions(id),
  text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'accepted', 'rejected')),
  resolved_by INTEGER,
  created_at INTEGER NOT NULL,
  resolved_at INTEGER,
  UNIQUE (action_id)
);

CREATE TABLE admin_roles (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'moderator', 'economy')),
  granted_by INTEGER,
  created_at INTEGER NOT NULL
);

-- Append-only: no UPDATE/DELETE allowed.
CREATE TABLE audit_logs (
  id INTEGER PRIMARY KEY,
  actor_user_id INTEGER,
  action TEXT NOT NULL,
  target_type TEXT,
  target_id TEXT,
  details TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_audit_time ON audit_logs(id);
CREATE TRIGGER audit_no_update BEFORE UPDATE ON audit_logs BEGIN SELECT RAISE(ABORT, 'audit log is append-only'); END;
CREATE TRIGGER audit_no_delete BEFORE DELETE ON audit_logs BEGIN SELECT RAISE(ABORT, 'audit log is append-only'); END;
-- Snapshots of closed periods are immutable too (admins cannot silently change results).
CREATE TRIGGER snapshots_no_update BEFORE UPDATE OF points, subject_id, rank ON ranking_snapshots BEGIN SELECT RAISE(ABORT, 'ranking snapshots are immutable'); END;
CREATE TRIGGER snapshots_no_delete BEFORE DELETE ON ranking_snapshots BEGIN SELECT RAISE(ABORT, 'ranking snapshots are immutable'); END;

CREATE TABLE game_config (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_by INTEGER,
  updated_at INTEGER NOT NULL
);

CREATE TABLE feature_flags (
  key TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL,
  updated_by INTEGER,
  updated_at INTEGER NOT NULL
);

-- Minimal first-party analytics (daily aggregates; no personal data).
CREATE TABLE analytics_daily (
  day TEXT NOT NULL,
  metric TEXT NOT NULL,
  value INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, metric)
);

-- Usage counters for free-tier guarding.
CREATE TABLE usage_daily (
  day TEXT NOT NULL,
  metric TEXT NOT NULL,
  value INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, metric)
);
