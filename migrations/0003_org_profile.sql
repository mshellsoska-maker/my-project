-- Organization public profile: a one-line pitch, a longer "about us" (stored in description), whether the
-- organization is recruiting and which professions it looks for. Moderators can hide the profile.
ALTER TABLE organizations ADD COLUMN tagline TEXT NOT NULL DEFAULT '';
ALTER TABLE organizations ADD COLUMN recruiting INTEGER NOT NULL DEFAULT 1 CHECK (recruiting IN (0, 1));
ALTER TABLE organizations ADD COLUMN hiring TEXT NOT NULL DEFAULT '[]';
ALTER TABLE organizations ADD COLUMN about_hidden INTEGER NOT NULL DEFAULT 0 CHECK (about_hidden IN (0, 1));
ALTER TABLE organizations ADD COLUMN about_updated_at INTEGER;
CREATE INDEX idx_organizations_recruiting ON organizations (status, recruiting, reputation DESC);
