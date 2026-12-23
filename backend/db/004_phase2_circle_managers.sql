-- Phase 2: Circle Manager per division (Master Data sheet: "Circle Manager (choose at least one)")
ALTER TABLE circles ADD COLUMN IF NOT EXISTS battery_manager_id BIGINT NULL;
ALTER TABLE circles ADD COLUMN IF NOT EXISTS power_manager_id BIGINT NULL;
ALTER TABLE circles ADD COLUMN IF NOT EXISTS ev_manager_id BIGINT NULL;
