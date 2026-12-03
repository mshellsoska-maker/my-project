-- Live streets: when the stored position was last set (teleport, or the end of a street session). A street
-- session saves its last tile once on leaving, and only if nothing newer moved the player meanwhile.
ALTER TABLE player_profiles ADD COLUMN pos_at INTEGER;
