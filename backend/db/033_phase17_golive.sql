-- Phase 17: go-live – settings, old-system case numbers, menu
CREATE TABLE IF NOT EXISTS app_settings (
  setting_key VARCHAR(80) NOT NULL PRIMARY KEY,
  setting_value TEXT NULL,
  updated_by VARCHAR(150) NULL,
  updated_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);
-- 17.5 – empty = every circle is live; otherwise only the listed circle ids open cases here
INSERT IGNORE INTO app_settings (setting_key, setting_value, updated_by) VALUES ('LIVE_CIRCLES', '', 'migration');

-- 17.3 – the case number from the old system (SFDC) stays on the case
ALTER TABLE cases ADD COLUMN IF NOT EXISTS legacy_case_number VARCHAR(80) NULL;
ALTER TABLE cases ADD COLUMN IF NOT EXISTS legacy_source VARCHAR(40) NULL;

INSERT IGNORE INTO reference_values (domain_code,value_code,display_value,sequence_no,is_active,is_system) VALUES
 ('STOCK_TXN_TYPE','OPENING','Opening stock',90,1,1);

INSERT INTO profile_navigation_permissions (profile_id, module_name, is_accessible)
SELECT p.id, 'go_live', 1 FROM user_profiles p WHERE p.name='System Administrator'
ON DUPLICATE KEY UPDATE is_accessible=1;
