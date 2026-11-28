-- Pulsar AI — схема базы данных (Cloudflare D1 / SQLite)
-- Применяется идемпотентно: CREATE TABLE IF NOT EXISTS.

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,            -- Telegram user id
  username TEXT,
  first_name TEXT,
  lang TEXT,
  created_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  source TEXT,                       -- код рекламной кампании (s_<code>)
  referrer_id INTEGER,               -- кто пригласил
  ref_rewarded INTEGER DEFAULT 0,    -- бонус пригласившему выдан
  plan TEXT DEFAULT 'free',
  plan_until INTEGER DEFAULT 0,      -- unix time окончания оплаченного периода
  sub_credits INTEGER DEFAULT 0,     -- кредиты текущего периода подписки
  bonus_credits INTEGER DEFAULT 0,   -- бессрочные кредиты (пакеты, бонусы, промокоды)
  daily_used INTEGER DEFAULT 0,
  daily_date TEXT,
  total_requests INTEGER DEFAULT 0,
  sub_charge_id TEXT,                -- charge id первой оплаты Star-подписки
  sub_canceled INTEGER DEFAULT 0,
  state TEXT,                        -- состояние диалога в боте
  bot_mode TEXT DEFAULT 'assistant',
  model TEXT DEFAULT 'fast',
  bot_dialog_id INTEGER,
  notify INTEGER DEFAULT 1,
  banned INTEGER DEFAULT 0,
  last_req_ms INTEGER DEFAULT 0,
  support_ai_date TEXT,
  support_ai_used INTEGER DEFAULT 0,
  expiry_notified INTEGER DEFAULT 0,
  order_draft TEXT                   -- черновик брифа «Бот под ключ» (JSON)
);
CREATE INDEX IF NOT EXISTS idx_users_created ON users(created_at);
CREATE INDEX IF NOT EXISTS idx_users_ref ON users(referrer_id);
CREATE INDEX IF NOT EXISTS idx_users_source ON users(source);

CREATE TABLE IF NOT EXISTS dialogs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  title TEXT,
  mode TEXT DEFAULT 'assistant',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_dialogs_user ON dialogs(user_id, updated_at);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  dialog_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_messages_dialog ON messages(dialog_id, id);
CREATE INDEX IF NOT EXISTS idx_messages_created ON messages(created_at);

CREATE TABLE IF NOT EXISTS usage (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  kind TEXT NOT NULL,                -- chat | image | voice | support_ai | system
  model TEXT,
  credits INTEGER DEFAULT 0,
  cost_usd REAL DEFAULT 0,
  ok INTEGER DEFAULT 1,
  via TEXT,                          -- bot | app
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_usage_user ON usage(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_usage_created ON usage(created_at);

CREATE TABLE IF NOT EXISTS daily_stats (
  day TEXT PRIMARY KEY,
  cost_usd REAL DEFAULT 0,
  free_cost_usd REAL DEFAULT 0,
  requests INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  charge_id TEXT NOT NULL UNIQUE,    -- telegram_payment_charge_id (защита от двойной обработки)
  product TEXT NOT NULL,
  stars INTEGER NOT NULL,
  is_recurring INTEGER DEFAULT 0,
  is_first_recurring INTEGER DEFAULT 0,
  sub_expiration INTEGER,
  status TEXT DEFAULT 'paid',        -- paid | refunded
  is_test INTEGER DEFAULT 0,         -- 1 = тестовый платёж, не считается выручкой
  created_at INTEGER NOT NULL,
  refunded_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_payments_user ON payments(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_payments_created ON payments(created_at);

CREATE TABLE IF NOT EXISTS promos (
  code TEXT PRIMARY KEY,
  kind TEXT NOT NULL,                -- credits | plan
  credits INTEGER DEFAULT 0,
  plan TEXT,
  days INTEGER DEFAULT 0,
  max_uses INTEGER DEFAULT 1,
  used INTEGER DEFAULT 0,
  expires_at INTEGER DEFAULT 0,
  active INTEGER DEFAULT 1,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS promo_uses (
  code TEXT NOT NULL,
  user_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (code, user_id)
);

CREATE TABLE IF NOT EXISTS ref_rewards (
  inviter_id INTEGER NOT NULL,
  invitee_id INTEGER NOT NULL PRIMARY KEY,
  credits INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ref_rewards_inviter ON ref_rewards(inviter_id, created_at);

CREATE TABLE IF NOT EXISTS campaigns (
  code TEXT PRIMARY KEY,
  name TEXT,
  clicks INTEGER DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  text TEXT NOT NULL,
  status TEXT DEFAULT 'draft',       -- draft | approved | posted | rejected
  origin TEXT DEFAULT 'plan',        -- plan | ai | manual
  created_at INTEGER NOT NULL,
  posted_at INTEGER,
  channel_msg_id INTEGER
);

CREATE TABLE IF NOT EXISTS tickets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  text TEXT NOT NULL,
  status TEXT DEFAULT 'open',        -- open | answered | closed
  answer TEXT,
  admin_msg_id INTEGER,
  created_at INTEGER NOT NULL,
  answered_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_tickets_admin_msg ON tickets(admin_msg_id);

CREATE TABLE IF NOT EXISTS transcripts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  text TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS errors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  place TEXT,
  message TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_errors_created ON errors(created_at);

CREATE TABLE IF NOT EXISTS updates_seen (
  update_id INTEGER PRIMARY KEY,
  created_at INTEGER NOT NULL
);

-- Заказы «Бот под ключ»
CREATE TABLE IF NOT EXISTS bot_orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  username TEXT,
  first_name TEXT,
  brief TEXT NOT NULL,               -- JSON брифа клиента
  price_rub INTEGER NOT NULL,
  stars INTEGER,
  pay_method TEXT,                   -- card | stars
  status TEXT DEFAULT 'awaiting_payment', -- awaiting_payment | payment_claimed | paid | generating | ready | sent | live | canceled
  bot_id INTEGER,                    -- client_bots.id
  gen_attempts INTEGER DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  claimed_at INTEGER,
  paid_at INTEGER,
  ready_at INTEGER,
  sent_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_bot_orders_user ON bot_orders(user_id, id);
CREATE INDEX IF NOT EXISTS idx_bot_orders_status ON bot_orders(status);

-- Боты клиентов (работают на нашем сервере: демо внутри главного бота, после подключения токена — под своим именем)
CREATE TABLE IF NOT EXISTS client_bots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER,
  admin_id INTEGER NOT NULL,         -- Telegram ID клиента-владельца бота (получает заявки)
  slug TEXT UNIQUE NOT NULL,
  config TEXT NOT NULL,              -- JSON: тексты, услуги, FAQ, функции
  status TEXT DEFAULT 'demo',        -- demo | live | disabled
  token TEXT,                        -- токен бота клиента (никогда не отдаётся через API)
  bot_username TEXT,
  webhook_secret TEXT,
  ai_date TEXT,
  ai_used INTEGER DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS client_users (
  bot_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  first_name TEXT,
  username TEXT,
  state TEXT,
  draft TEXT,
  created_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  PRIMARY KEY (bot_id, user_id)
);

CREATE TABLE IF NOT EXISTS client_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bot_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  username TEXT,
  name TEXT,
  contact TEXT,
  service TEXT,
  comment TEXT,
  is_demo INTEGER DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_client_requests_bot ON client_requests(bot_id, id);

CREATE TABLE IF NOT EXISTS client_updates_seen (
  bot_id INTEGER NOT NULL,
  update_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (bot_id, update_id)
);

-- Связь сообщений владельцу с заказами (ответ Reply → пересылка клиенту)
CREATE TABLE IF NOT EXISTS admin_links (
  msg_id INTEGER NOT NULL,
  chat_id INTEGER NOT NULL,
  kind TEXT NOT NULL,
  ref_id INTEGER NOT NULL,
  PRIMARY KEY (chat_id, msg_id)
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Секреты, введённые владельцем через страницу настройки (никогда не отдаются через API)
CREATE TABLE IF NOT EXISTS secrets (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
