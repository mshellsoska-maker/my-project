-- Businesses (docs/ECONOMY.md "Businesses"): any player can buy a workplace and earns from the shifts worked there.
-- The business till is a wallet ('system', <building id>, 'till'); wages for running shifts are held in escrow.
ALTER TABLE buildings ADD COLUMN wage_pm INTEGER NOT NULL DEFAULT 1000 CHECK (wage_pm BETWEEN 500 AND 1500);
ALTER TABLE buildings ADD COLUMN sale_price INTEGER CHECK (sale_price IS NULL OR sale_price > 0);
ALTER TABLE buildings ADD COLUMN acquired_at INTEGER;
-- Snapshot of the employer's terms when the shift started, and the money flow when it ended.
ALTER TABLE job_shifts ADD COLUMN wage_pm INTEGER;
ALTER TABLE job_shifts ADD COLUMN reserved INTEGER NOT NULL DEFAULT 0 CHECK (reserved >= 0);
ALTER TABLE job_shifts ADD COLUMN revenue INTEGER;
ALTER TABLE job_shifts ADD COLUMN wage INTEGER;
ALTER TABLE job_shifts ADD COLUMN tax INTEGER;
CREATE INDEX idx_shifts_building ON job_shifts(building_id, completed_at);
CREATE INDEX idx_buildings_sale ON buildings(sale_price) WHERE sale_price IS NOT NULL;
