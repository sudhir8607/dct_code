-- Phase 1: Login, sessions, profiles and permissions
-- Safe to run more than once.

-- Change history table (used by recordAudit; was missing from the base schema)
CREATE TABLE IF NOT EXISTS audit_events (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  event_type VARCHAR(60) NOT NULL,
  entity_name VARCHAR(120) NOT NULL,
  entity_id VARCHAR(120) NOT NULL,
  actor VARCHAR(255) NULL,
  before_data LONGTEXT NULL,
  after_data LONGTEXT NULL,
  event_time TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_audit_entity (entity_name, entity_id)
);

-- User account controls (fields from the Master Data sheet: Expired, Locked)
ALTER TABLE users ADD COLUMN IF NOT EXISTS expired TINYINT(1) NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS locked TINYINT(1) NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS failed_login_count INT NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at DATETIME NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_changed_at DATETIME NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password TINYINT(1) NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS grade_id BIGINT NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS circle_id BIGINT NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS zone_id BIGINT NULL;

-- Login sessions (one row per login; only a hash of the token is stored)
CREATE TABLE IF NOT EXISTS auth_sessions (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  token_hash CHAR(64) NOT NULL,
  user_id BIGINT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at DATETIME NOT NULL,
  revoked_at DATETIME NULL,
  ip_address VARCHAR(64) NULL,
  UNIQUE KEY uq_session_token (token_hash),
  KEY idx_session_user (user_id)
);

-- Profiles: a short description and an "all access" switch for administrators
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS description VARCHAR(255) NULL;
ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS is_admin TINYINT(1) NOT NULL DEFAULT 0;

-- Standard profiles (from the roles in the Approval Hierarchy sheet)
INSERT IGNORE INTO user_profiles (name, description, is_admin) VALUES
  ('System Administrator', 'Full access to every screen and setting', 1),
  ('Call Centre', 'Takes calls, opens cases, prepares quotes', 0),
  ('Call Centre Head', 'Leads the call centre, approves CC expenses', 0),
  ('Engineer', 'Field service engineer', 0),
  ('Vendor', 'Outside service partner', 0),
  ('Service Centre Head (SCH)', 'Runs a circle service centre', 0),
  ('Zonal Head / RSH', 'Regional / zonal service head', 0),
  ('HOD', 'Head of department', 0),
  ('Main Store (Inventory)', 'Main warehouse and inventory head', 0),
  ('Repair Centre (NRC)', 'National repair centre and repair engineers', 0),
  ('Commercial', 'Price, tax, quotes and invoicing', 0),
  ('Finance', 'Final claim approval and SAP posting', 0);

-- Standard roles (reporting hierarchy)
INSERT IGNORE INTO user_roles (name, parent_role_id) VALUES ('HOD', NULL);
INSERT IGNORE INTO user_roles (name, parent_role_id) SELECT 'Zonal Head / RSH', id FROM user_roles WHERE name='HOD';
INSERT IGNORE INTO user_roles (name, parent_role_id) SELECT 'Service Centre Head (SCH)', id FROM user_roles WHERE name='Zonal Head / RSH';
INSERT IGNORE INTO user_roles (name, parent_role_id) SELECT 'Engineer', id FROM user_roles WHERE name='Service Centre Head (SCH)';
INSERT IGNORE INTO user_roles (name, parent_role_id) SELECT 'Vendor', id FROM user_roles WHERE name='Service Centre Head (SCH)';
INSERT IGNORE INTO user_roles (name, parent_role_id) SELECT 'Call Centre Head', id FROM user_roles WHERE name='HOD';
INSERT IGNORE INTO user_roles (name, parent_role_id) SELECT 'Call Centre', id FROM user_roles WHERE name='Call Centre Head';
INSERT IGNORE INTO user_roles (name, parent_role_id) SELECT 'Commercial Head', id FROM user_roles WHERE name='HOD';
INSERT IGNORE INTO user_roles (name, parent_role_id) SELECT 'Inventory Head', id FROM user_roles WHERE name='HOD';
INSERT IGNORE INTO user_roles (name, parent_role_id) SELECT 'Repair Centre Head', id FROM user_roles WHERE name='HOD';
INSERT IGNORE INTO user_roles (name, parent_role_id) SELECT 'Repair Engineer', id FROM user_roles WHERE name='Repair Centre Head';
INSERT IGNORE INTO user_roles (name, parent_role_id) SELECT 'Finance', id FROM user_roles WHERE name='HOD';
INSERT IGNORE INTO user_roles (name, parent_role_id) VALUES ('System Administrator', NULL);
