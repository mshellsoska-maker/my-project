-- Owner grants ("накрутка"): one row per applied grant. The unique key makes a retried request a no-op.
CREATE TABLE admin_grants (
  id INTEGER PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  admin_user_id INTEGER NOT NULL REFERENCES users(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  pc INTEGER NOT NULL DEFAULT 0 CHECK (pc >= 0),
  items TEXT NOT NULL DEFAULT '{}',
  level INTEGER,
  energy INTEGER NOT NULL DEFAULT 0,
  reason TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX admin_grants_user ON admin_grants (user_id, created_at);
