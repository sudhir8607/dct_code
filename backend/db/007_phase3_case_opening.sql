-- Phase 3: Case opening by the Call Centre
-- Sources: "DCT - Process Flow-Case Flow.pdf", "Call Center Checklist.pdf",
--          "Manual Asset Creation Form.pdf", Approval Hierarchy sheet "SA_Case - Stages_Status"

-- Case: stage, warranty at opening, exceptional handling, SCH assignment, who created it
ALTER TABLE cases ADD COLUMN IF NOT EXISTS stage VARCHAR(80) NULL;
ALTER TABLE cases ADD COLUMN IF NOT EXISTS warranty_status VARCHAR(40) NULL;
ALTER TABLE cases ADD COLUMN IF NOT EXISTS is_exceptional TINYINT(1) NOT NULL DEFAULT 0;
ALTER TABLE cases ADD COLUMN IF NOT EXISTS reported_serial_no VARCHAR(150) NULL;
ALTER TABLE cases ADD COLUMN IF NOT EXISTS sch_user_id BIGINT NULL;
ALTER TABLE cases ADD COLUMN IF NOT EXISTS engineer_user_id BIGINT NULL;
ALTER TABLE cases ADD COLUMN IF NOT EXISTS zone_id BIGINT NULL;
ALTER TABLE cases ADD COLUMN IF NOT EXISTS caller_name VARCHAR(180) NULL;
ALTER TABLE cases ADD COLUMN IF NOT EXISTS caller_mobile VARCHAR(40) NULL;
ALTER TABLE cases ADD COLUMN IF NOT EXISTS resolution_type VARCHAR(80) NULL;
ALTER TABLE cases ADD COLUMN IF NOT EXISTS pre_registration_id BIGINT NULL;
ALTER TABLE cases ADD COLUMN IF NOT EXISTS checklist_id BIGINT NULL;
ALTER TABLE cases ADD COLUMN IF NOT EXISTS created_by_user_id BIGINT NULL;
ALTER TABLE cases ADD COLUMN IF NOT EXISTS remarks TEXT NULL;

-- Draft (pre-registration): links to the call details
ALTER TABLE pre_registration_cases ADD COLUMN IF NOT EXISTS account_id BIGINT NULL;
ALTER TABLE pre_registration_cases ADD COLUMN IF NOT EXISTS site_id BIGINT NULL;
ALTER TABLE pre_registration_cases ADD COLUMN IF NOT EXISTS asset_id BIGINT NULL;
ALTER TABLE pre_registration_cases ADD COLUMN IF NOT EXISTS circle_id BIGINT NULL;
ALTER TABLE pre_registration_cases ADD COLUMN IF NOT EXISTS checklist_id BIGINT NULL;
ALTER TABLE pre_registration_cases ADD COLUMN IF NOT EXISTS created_by_user_id BIGINT NULL;
ALTER TABLE pre_registration_cases ADD COLUMN IF NOT EXISTS decided_by_user_id BIGINT NULL;
ALTER TABLE pre_registration_cases ADD COLUMN IF NOT EXISTS decided_at DATETIME NULL;

-- Call Center Checklist V1 answers (one per call)
CREATE TABLE IF NOT EXISTS case_checklists (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  -- 1. General details
  product_serial_no VARCHAR(150) NULL,
  product_part_code VARCHAR(100) NULL,
  customer_name VARCHAR(255) NULL,
  site_ref VARCHAR(150) NULL,
  contact_name VARCHAR(180) NULL,
  contact_mobile VARCHAR(40) NULL,
  circle_state VARCHAR(120) NULL,
  district_city VARCHAR(120) NULL,
  -- 2A. Product configuration
  smr_type VARCHAR(40) NULL,
  system_type VARCHAR(20) NULL,
  installed_capacity_a VARCHAR(20) NULL,
  ultimate_capacity_a VARCHAR(20) NULL,
  controller_sw_version VARCHAR(40) NULL,
  -- 2B. DG conditions
  dg_rating_kva VARCHAR(20) NULL,
  dg_voltage_v VARCHAR(20) NULL,
  dg_neutral_earthed VARCHAR(10) NULL,
  dg_frequency_hz VARCHAR(20) NULL,
  dg_ne_voltage_no_load VARCHAR(20) NULL,
  dg_ne_voltage_on_load VARCHAR(20) NULL,
  -- 2C. EB conditions
  eb_ne_voltage_no_load VARCHAR(20) NULL,
  eb_ne_voltage_on_load VARCHAR(20) NULL,
  eb_rn_no_load VARCHAR(20) NULL,
  eb_yn_no_load VARCHAR(20) NULL,
  eb_bn_no_load VARCHAR(20) NULL,
  eb_rn_on_load VARCHAR(20) NULL,
  eb_yn_on_load VARCHAR(20) NULL,
  eb_bn_on_load VARCHAR(20) NULL,
  -- 2D. Other site conditions
  battery_capacity_ah VARCHAR(20) NULL,
  battery_count VARCHAR(20) NULL,
  lpu_class_b_available VARCHAR(5) NULL,
  ltp_fuse_count VARCHAR(20) NULL,
  fuse_condition VARCHAR(10) NULL,
  class_b_earth_ok VARCHAR(5) NULL,
  class_c_connections_ok VARCHAR(5) NULL,
  -- 3. Fault observed by customer representative
  fault_observed TEXT NULL,
  created_by_user_id BIGINT NULL,
  created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP
);

-- Case stages (sheet "SA_Case - Stages_Status")
INSERT IGNORE INTO reference_values (domain_code, value_code, display_value, sequence_no, is_active) VALUES
 ('CASE_STAGE','OPEN','Open',1,1),
 ('CASE_STAGE','PENDING_SCH_CONFIRMATION','Pending SCH Confirmation (Exceptional)',2,1),
 ('CASE_STAGE','PENDING_QUOTATION','Pending Quotation (with SCH)',3,1),
 ('CASE_STAGE','ASSIGNED_TO_DISPATCHER','Assigned to Dispatcher',4,1),
 ('CASE_STAGE','ASSIGNED_TO_ENGINEER','Assigned to Engineer',5,1),
 ('CASE_STAGE','QUOTE_SENT','Quote Sent',6,1),
 ('CASE_STAGE','DOCUMENT_TO_BE_RECEIVED','Document to be Received',7,1),
 ('CASE_STAGE','TO_BE_INVOICED','To be Invoiced',8,1),
 ('CASE_STAGE','INVOICED','Invoiced',9,1),
 ('CASE_STAGE','RESOLVED','Resolved',10,1);
