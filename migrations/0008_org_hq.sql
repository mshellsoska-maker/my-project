-- Every organization has a headquarters building (a new one on a free plot, or one the founder owned).
ALTER TABLE organizations ADD COLUMN hq_building_id INTEGER REFERENCES buildings(id);
CREATE UNIQUE INDEX idx_org_hq ON organizations(hq_building_id) WHERE hq_building_id IS NOT NULL;
