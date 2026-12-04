-- Homes & interiors (docs/GAME_DESIGN.md "Homes & interiors"). One row per interior that differs from its default:
-- a bought home (city house = unit 0, apartment = unit 1..N), or a renovated/furnished business or built home.
CREATE TABLE building_interiors (
  building_id INTEGER NOT NULL REFERENCES buildings(id),
  unit INTEGER NOT NULL DEFAULT 0 CHECK (unit >= 0),
  -- the player who bought this home (null for businesses and player-built homes: the building owner runs those)
  owner_user_id INTEGER REFERENCES users(id),
  level INTEGER NOT NULL DEFAULT 1 CHECK (level BETWEEN 1 AND 5),
  renovation INTEGER NOT NULL DEFAULT 0 CHECK (renovation BETWEEN 0 AND 3),
  decor TEXT NOT NULL DEFAULT '{}',
  visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('private', 'friends', 'public')),
  -- PC spent on the purchase and upgrades (selling back to the city refunds a share)
  invested INTEGER NOT NULL DEFAULT 0 CHECK (invested >= 0),
  acquired_at INTEGER,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (building_id, unit)
);
-- one bought home per player
CREATE UNIQUE INDEX uq_home_owner ON building_interiors(owner_user_id) WHERE owner_user_id IS NOT NULL;
