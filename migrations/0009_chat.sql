-- Private text chat between two players (owner decision 2026-12-03, DECISIONS.md #20).
-- Works only when BOTH players declared "I am 16+" in settings (a self-declaration, not a verified age).
-- Messages are kept 30 days (cron), except those under an open report; reports keep their own snapshot.

-- Self-declared 16+: time it was declared, NULL = not declared (chat off for this player).
ALTER TABLE player_profiles ADD COLUMN age16_at INTEGER;

-- One conversation per pair of players, stored with user_a < user_b.
CREATE TABLE dm_threads (
  id INTEGER PRIMARY KEY,
  user_a INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_b INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_by INTEGER NOT NULL,
  last_msg_id INTEGER NOT NULL DEFAULT 0,
  last_sender_id INTEGER,
  last_at INTEGER NOT NULL,
  -- read markers: the last message id each side has seen
  a_read_id INTEGER NOT NULL DEFAULT 0,
  b_read_id INTEGER NOT NULL DEFAULT 0,
  -- lifetime counts per side (anti-spam: a stranger who gets no reply may send only a few messages)
  a_sent INTEGER NOT NULL DEFAULT 0 CHECK (a_sent >= 0),
  b_sent INTEGER NOT NULL DEFAULT 0 CHECK (b_sent >= 0),
  created_at INTEGER NOT NULL,
  CHECK (user_a < user_b),
  UNIQUE (user_a, user_b)
);
CREATE INDEX idx_dm_threads_a ON dm_threads(user_a, last_at);
CREATE INDEX idx_dm_threads_b ON dm_threads(user_b, last_at);

CREATE TABLE dm_messages (
  id INTEGER PRIMARY KEY,
  thread_id INTEGER NOT NULL REFERENCES dm_threads(id) ON DELETE CASCADE,
  sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text TEXT NOT NULL CHECK (length(text) BETWEEN 1 AND 500),
  -- 1 = hidden by a moderator (audited); the text stays for moderators until retention removes it
  hidden INTEGER NOT NULL DEFAULT 0 CHECK (hidden IN (0, 1)),
  idempotency_key TEXT UNIQUE,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_dm_messages_thread ON dm_messages(thread_id, id);
CREATE INDEX idx_dm_messages_sender ON dm_messages(sender_id, created_at);
CREATE INDEX idx_dm_messages_created ON dm_messages(created_at);

-- Reports keep a snapshot of reported content (chat messages) so moderators see it after deletion.
ALTER TABLE reports ADD COLUMN snapshot TEXT;
CREATE INDEX idx_reports_target ON reports(target_type, target_id, status);
