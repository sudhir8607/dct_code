-- Phase 8: Preventive Maintenance contracts, PM visit schedule, PM billing schedule, linked cases
-- Source: guide Phase 8 (8.1 PM flow from customer PO, 8.2 billing schedule e.g. 2 PMs a year with 4 quarterly bills, 8.4 fault during PM)

CREATE TABLE IF NOT EXISTS pm_contracts (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  contract_number VARCHAR(60) NOT NULL UNIQUE,
  account_id BIGINT NOT NULL,
  circle_id BIGINT NULL,
  po_number VARCHAR(120) NOT NULL,
  po_date DATE NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  pm_per_year INT NOT NULL DEFAULT 2,
  bills_per_year INT NOT NULL DEFAULT 4,
  contract_value DECIMAL(14,2) NOT NULL DEFAULT 0,
  status VARCHAR(40) NOT NULL DEFAULT 'Draft',
  remarks TEXT NULL,
  created_by_user_id BIGINT NULL,
  activated_by_user_id BIGINT NULL,
  activated_at DATETIME NULL,
  created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS pm_contract_sites (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  contract_id BIGINT NOT NULL,
  site_id BIGINT NOT NULL,
  UNIQUE KEY uq_pm_site (contract_id, site_id)
);
CREATE TABLE IF NOT EXISTS pm_schedule (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  contract_id BIGINT NOT NULL,
  site_id BIGINT NOT NULL,
  visit_no INT NOT NULL,
  due_date DATE NOT NULL,
  status VARCHAR(40) NOT NULL DEFAULT 'Planned',
  case_id BIGINT NULL,
  reminded_at DATETIME NULL,
  KEY idx_pm_due (status, due_date)
);
CREATE TABLE IF NOT EXISTS pm_bills (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  contract_id BIGINT NOT NULL,
  bill_no INT NOT NULL,
  period_from DATE NOT NULL,
  period_to DATE NOT NULL,
  due_date DATE NOT NULL,
  amount DECIMAL(14,2) NOT NULL,
  status VARCHAR(40) NOT NULL DEFAULT 'Planned',
  invoice_number VARCHAR(120) NULL,
  invoice_date DATE NULL,
  invoiced_by_user_id BIGINT NULL,
  reminded_at DATETIME NULL,
  KEY idx_pm_bill_due (status, due_date)
);
ALTER TABLE cases ADD COLUMN IF NOT EXISTS pm_schedule_id BIGINT NULL;
ALTER TABLE cases ADD COLUMN IF NOT EXISTS customer_po_number VARCHAR(120) NULL;

INSERT IGNORE INTO lov_types (code,name,module,source,is_system) VALUES
 ('PM_CONTRACT_STATUS','PM contract status','Preventive Maintenance','Guide 8.1',1),
 ('PM_VISIT_STATUS','PM schedule visit status','Preventive Maintenance','Guide 8.1',1),
 ('PM_BILL_STATUS','PM bill status','Preventive Maintenance','Guide 8.2',1);
INSERT IGNORE INTO reference_values (domain_code,value_code,display_value,sequence_no,is_active,is_system) VALUES
 ('PM_CONTRACT_STATUS','DRAFT','Draft',1,1,1),
 ('PM_CONTRACT_STATUS','ACTIVE','Active',2,1,1),
 ('PM_CONTRACT_STATUS','EXPIRED','Expired',3,1,1),
 ('PM_CONTRACT_STATUS','CANCELLED','Cancelled',4,1,1),
 ('PM_VISIT_STATUS','PLANNED','Planned',1,1,1),
 ('PM_VISIT_STATUS','CASE_CREATED','Case Created',2,1,1),
 ('PM_VISIT_STATUS','DONE','Done',3,1,1),
 ('PM_VISIT_STATUS','CANCELLED','Cancelled',4,1,1),
 ('PM_BILL_STATUS','PLANNED','Planned',1,1,1),
 ('PM_BILL_STATUS','DUE','Due',2,1,1),
 ('PM_BILL_STATUS','INVOICED','Invoiced',3,1,1),
 ('PM_BILL_STATUS','CANCELLED','Cancelled',4,1,1);
