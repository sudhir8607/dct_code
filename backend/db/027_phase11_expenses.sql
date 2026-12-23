-- Phase 11: Expense Management
-- Source: guide Phase 11, DCT - Expense Management.docx (purposes / types, form fields, detail heads, Notes & Attachments, approval flows,
-- approved / rejected history), DCT-TA-DA ENTITLEMENT AS PER POLICY.xlsx (grade limits, A/B/C cities, 4.50 / 7.50 per km), NEW CRM GL CODE.xlsx

ALTER TABLE expenses ADD COLUMN IF NOT EXISTS purpose_code VARCHAR(40) NULL;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS type_code VARCHAR(40) NULL;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS travel_start_at DATETIME NULL;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS travel_end_at DATETIME NULL;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS remarks TEXT NULL;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS grade_id BIGINT NULL;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS workflow_code VARCHAR(60) NULL;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS policy_flag TINYINT(1) NOT NULL DEFAULT 0;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS policy_notes TEXT NULL;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS submitted_at DATETIME NULL;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS finance_remarks TEXT NULL;

ALTER TABLE expense_lines ADD COLUMN IF NOT EXISTS head_code VARCHAR(40) NULL;
ALTER TABLE expense_lines ADD COLUMN IF NOT EXISTS from_place VARCHAR(150) NULL;
ALTER TABLE expense_lines ADD COLUMN IF NOT EXISTS to_place VARCHAR(150) NULL;
ALTER TABLE expense_lines ADD COLUMN IF NOT EXISTS travel_mode VARCHAR(40) NULL;
ALTER TABLE expense_lines ADD COLUMN IF NOT EXISTS km DECIMAL(10,2) NULL;
ALTER TABLE expense_lines ADD COLUMN IF NOT EXISTS nights INT NULL;
ALTER TABLE expense_lines ADD COLUMN IF NOT EXISTS days INT NULL;
ALTER TABLE expense_lines ADD COLUMN IF NOT EXISTS city_name VARCHAR(120) NULL;
ALTER TABLE expense_lines ADD COLUMN IF NOT EXISTS city_class VARCHAR(5) NULL;
ALTER TABLE expense_lines ADD COLUMN IF NOT EXISTS self_arranged TINYINT(1) NOT NULL DEFAULT 0;
ALTER TABLE expense_lines ADD COLUMN IF NOT EXISTS limit_amount DECIMAL(14,2) NULL;
ALTER TABLE expense_lines ADD COLUMN IF NOT EXISTS over_limit TINYINT(1) NOT NULL DEFAULT 0;
ALTER TABLE expense_lines ADD COLUMN IF NOT EXISTS policy_note VARCHAR(255) NULL;
ALTER TABLE expense_lines ADD COLUMN IF NOT EXISTS gl_code_id BIGINT NULL;

-- purpose of visit: more than one visit per expense
CREATE TABLE IF NOT EXISTS expense_visits (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  expense_id BIGINT NOT NULL,
  case_id BIGINT NULL,
  visit_date DATE NULL,
  place VARCHAR(150) NULL,
  purpose VARCHAR(255) NOT NULL,
  KEY idx_ev (expense_id)
);

INSERT IGNORE INTO lov_types (code,name,module,source,is_system) VALUES
 ('EXPENSE_PURPOSE','Expense purpose','Expense','DCT - Expense Management.docx',1),
 ('EXPENSE_HEAD','Expense detail head','Expense','DCT - Expense Management.docx (tour, lodging, boarding, local conveyance, other)',1),
 ('TRAVEL_MODE','Mode of travel','Expense','TA/DA entitlement sheet',0);
INSERT IGNORE INTO reference_values (domain_code,value_code,display_value,sequence_no,is_active,is_system) VALUES
 ('EXPENSE_PURPOSE','CASE','Case',1,1,1),
 ('EXPENSE_PURPOSE','OFFICIAL','Official',2,1,1),
 ('EXPENSE_PURPOSE','TRAINING','Training',3,1,1),
 ('EXPENSE_HEAD','TOUR_FARE','Tour fare (travel A to B)',1,1,1),
 ('EXPENSE_HEAD','LODGING','Lodging',2,1,1),
 ('EXPENSE_HEAD','BOARDING','Boarding (DA)',3,1,1),
 ('EXPENSE_HEAD','LOCAL_CONVEYANCE','Local conveyance',4,1,1),
 ('EXPENSE_HEAD','MOBILE','Mobile bill',5,1,1),
 ('EXPENSE_HEAD','COURIER','Courier bill',6,1,1),
 ('EXPENSE_HEAD','OTHER','Other charges',7,1,1),
 ('TRAVEL_MODE','AIR','Air',1,1,0),
 ('TRAVEL_MODE','RAIL','Rail',2,1,0),
 ('TRAVEL_MODE','BUS','Bus',3,1,0),
 ('TRAVEL_MODE','TAXI','Taxi / shared taxi',4,1,0),
 ('TRAVEL_MODE','AUTO','Auto',5,1,0),
 ('TRAVEL_MODE','OWN_TWO_WHEELER','Own two-wheeler (per km)',6,1,0),
 ('TRAVEL_MODE','OWN_CAR','Own car (per km)',7,1,0);
-- expense types under their purpose (Case: Tour / Other than tour; Official: Mobile / Courier / Others; Training)
UPDATE reference_values SET parent_code='CASE' WHERE domain_code='EXPENSE_TYPE' AND value_code IN ('TOUR','OTHER_THAN_TOUR');
INSERT IGNORE INTO reference_values (domain_code,value_code,display_value,sequence_no,is_active,is_system,parent_code) VALUES
 ('EXPENSE_TYPE','MOBILE','Mobile Expense',3,1,1,'OFFICIAL'),
 ('EXPENSE_TYPE','COURIER','Courier Bill',4,1,1,'OFFICIAL'),
 ('EXPENSE_TYPE','OFFICIAL_OTHERS','Others (official purchase)',5,1,1,'OFFICIAL'),
 ('EXPENSE_TYPE','OFFICIAL_TRAINING','Official Training',6,1,1,'TRAINING');

-- Expense Management menu for everyone who claims expenses
INSERT INTO profile_navigation_permissions (profile_id, module_name, is_accessible)
SELECT p.id, 'expenses', 1 FROM user_profiles p
 WHERE p.name IN ('Engineer','Service Centre Head (SCH)','Zonal Head / RSH','Commercial','Main Store (Inventory)','Call Centre','Call Centre Head','HOD','Finance','Repair Centre (NRC)')
ON DUPLICATE KEY UPDATE is_accessible=1;
