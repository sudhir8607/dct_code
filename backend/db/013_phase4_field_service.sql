-- Phase 4: Engineer visit (service appointment)
-- Sources: Approval Hierarchy (Case - SA rows, 2nd SA Approval), sheet "SA_Case - Stages_Status", CM Process, Case Flow chart

-- Engineers work in a circle (area) and hold stock at a location
ALTER TABLE service_resources ADD COLUMN IF NOT EXISTS circle_id BIGINT NULL;
ALTER TABLE service_resources ADD COLUMN IF NOT EXISTS is_vendor TINYINT(1) NOT NULL DEFAULT 0;

-- Visit details
ALTER TABLE service_appointments ADD COLUMN IF NOT EXISTS engineer_user_id BIGINT NULL;
ALTER TABLE service_appointments ADD COLUMN IF NOT EXISTS sch_user_id BIGINT NULL;
ALTER TABLE service_appointments ADD COLUMN IF NOT EXISTS circle_id BIGINT NULL;
ALTER TABLE service_appointments ADD COLUMN IF NOT EXISTS zone_id BIGINT NULL;
ALTER TABLE service_appointments ADD COLUMN IF NOT EXISTS visit_no INT NOT NULL DEFAULT 1;
ALTER TABLE service_appointments ADD COLUMN IF NOT EXISTS parent_appointment_id BIGINT NULL;
ALTER TABLE service_appointments ADD COLUMN IF NOT EXISTS assignment_type VARCHAR(40) NULL;
ALTER TABLE service_appointments ADD COLUMN IF NOT EXISTS resolution_type VARCHAR(80) NULL;
ALTER TABLE service_appointments ADD COLUMN IF NOT EXISTS work_done TEXT NULL;
ALTER TABLE service_appointments ADD COLUMN IF NOT EXISTS not_done_reason TEXT NULL;
ALTER TABLE service_appointments ADD COLUMN IF NOT EXISTS issue_owner VARCHAR(80) NULL;
ALTER TABLE service_appointments ADD COLUMN IF NOT EXISTS is_chargeable TINYINT(1) NOT NULL DEFAULT 0;
ALTER TABLE service_appointments ADD COLUMN IF NOT EXISTS revisit_status VARCHAR(80) NULL;
ALTER TABLE service_appointments ADD COLUMN IF NOT EXISTS revisit_remarks TEXT NULL;
ALTER TABLE service_appointments ADD COLUMN IF NOT EXISTS report_attachment_id BIGINT NULL;
ALTER TABLE service_appointments ADD COLUMN IF NOT EXISTS customer_rep_name VARCHAR(180) NULL;
ALTER TABLE service_appointments ADD COLUMN IF NOT EXISTS without_sa TINYINT(1) NOT NULL DEFAULT 0;
ALTER TABLE service_appointments ADD COLUMN IF NOT EXISTS created_by_user_id BIGINT NULL;

-- Parts used on a visit (recorded only; stock is reduced in Phase 9)
CREATE TABLE IF NOT EXISTS service_appointment_parts (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  appointment_id BIGINT NOT NULL,
  product_id BIGINT NULL,
  part_code VARCHAR(100) NULL,
  quantity DECIMAL(14,3) NOT NULL DEFAULT 1,
  faulty_serial_no VARCHAR(150) NULL,
  fitted_serial_no VARCHAR(150) NULL,
  remarks VARCHAR(255) NULL,
  created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_sap_appt (appointment_id)
);

-- Lists for this phase (list master)
INSERT IGNORE INTO lov_types (code,name,module,source,is_system) VALUES
 ('REVISIT_STATUS','2nd visit request status','Service','Approval hierarchy (2nd SA Approval)',1),
 ('ISSUE_OWNER','Whose issue (re-visit charge)','Service','Case Flow chart',1),
 ('SA_ASSIGNMENT','How the visit was assigned','Service','Approval hierarchy',1),
 ('SA_RESOLUTION','How the visit ended','Service','Case Flow chart',1);
INSERT IGNORE INTO reference_values (domain_code,value_code,display_value,sequence_no,is_active,is_system,description) VALUES
 ('REVISIT_STATUS','PENDING_SCH','Pending SCH Approval',1,1,1,NULL),
 ('REVISIT_STATUS','PENDING_RSH','Pending Zonal Head Approval',2,1,1,NULL),
 ('REVISIT_STATUS','APPROVED','Approved',3,1,1,NULL),
 ('REVISIT_STATUS','REJECTED','Rejected',4,1,1,NULL),
 ('ISSUE_OWNER','EXICOM','Exicom issue (free re-visit)',1,1,1,'Re-visit is not charged'),
 ('ISSUE_OWNER','CUSTOMER','Customer issue (chargeable re-visit)',2,1,1,'Re-visit is charged to the customer'),
 ('SA_ASSIGNMENT','AUTO','Auto',1,1,1,NULL),
 ('SA_ASSIGNMENT','MANUAL','Manual (SCH)',2,1,1,NULL),
 ('SA_RESOLUTION','PHONE','Fixed on phone by engineer',1,1,1,NULL),
 ('SA_RESOLUTION','SITE_VISIT','Site visit',2,1,1,NULL);
-- Visit statuses and claim statuses drive the rules
UPDATE reference_values SET is_system=1 WHERE domain_code IN ('SA_STATUS','SA_CLAIM_STATUS');
UPDATE lov_types SET is_system=1 WHERE code IN ('SA_STATUS','SA_CLAIM_STATUS');
