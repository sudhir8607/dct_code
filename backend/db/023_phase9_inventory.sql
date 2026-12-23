-- Phase 9: Inventory (good stock)
-- Source: guide Phase 9, Inventory Management.pdf (PR/PT, GRN in CRM, challan from CRM, MSL/HSL auto requests weekly/fortnightly,
-- urgent manual requests), Approval sheet "Inventory Management – Good Stock" (PR Initiation / Product Transfer – receipt of material)

-- 9.1 stock places
ALTER TABLE locations ADD COLUMN IF NOT EXISTS location_code VARCHAR(60) NULL;
ALTER TABLE locations ADD COLUMN IF NOT EXISTS owner_user_id BIGINT NULL;
ALTER TABLE locations ADD COLUMN IF NOT EXISTS circle_id BIGINT NULL;
ALTER TABLE locations ADD COLUMN IF NOT EXISTS supplier_location_id BIGINT NULL;
ALTER TABLE locations ADD COLUMN IF NOT EXISTS address TEXT NULL;
ALTER TABLE locations ADD COLUMN IF NOT EXISTS created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP;

-- 9.5 serialized vs counted
ALTER TABLE products ADD COLUMN IF NOT EXISTS is_serialized TINYINT(1) NOT NULL DEFAULT 0;
ALTER TABLE products ADD COLUMN IF NOT EXISTS unit_of_measure VARCHAR(20) NULL DEFAULT 'Nos';

-- counted stock in lots (oldest first = FIFO)
CREATE TABLE IF NOT EXISTS stock_lots (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  product_id BIGINT NOT NULL,
  location_id BIGINT NOT NULL,
  stock_status VARCHAR(20) NOT NULL DEFAULT 'OK',
  qty DECIMAL(14,3) NOT NULL,
  received_at DATETIME NOT NULL,
  source_txn VARCHAR(80) NULL,
  KEY idx_lot (product_id, location_id, stock_status, received_at)
);
-- serialized stock: one row per serial number
CREATE TABLE IF NOT EXISTS stock_serials (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  serial_no VARCHAR(120) NOT NULL,
  product_id BIGINT NOT NULL,
  location_id BIGINT NULL,
  stock_status VARCHAR(20) NOT NULL DEFAULT 'OK',
  received_at DATETIME NOT NULL,
  transfer_id BIGINT NULL,
  last_txn VARCHAR(80) NULL,
  UNIQUE KEY uq_serial (product_id, serial_no),
  KEY idx_serial_loc (location_id, product_id, stock_status)
);
ALTER TABLE inventory_transactions ADD COLUMN IF NOT EXISTS stock_status VARCHAR(20) NULL;
ALTER TABLE inventory_transactions ADD COLUMN IF NOT EXISTS serial_no VARCHAR(120) NULL;
ALTER TABLE inventory_transactions ADD COLUMN IF NOT EXISTS created_by_user_id BIGINT NULL;
ALTER TABLE inventory_transactions ADD COLUMN IF NOT EXISTS transfer_id BIGINT NULL;
ALTER TABLE inventory_transactions ADD COLUMN IF NOT EXISTS grn_id BIGINT NULL;

-- 9.2 product requests
ALTER TABLE product_requests ADD COLUMN IF NOT EXISTS is_urgent TINYINT(1) NOT NULL DEFAULT 0;
ALTER TABLE product_requests ADD COLUMN IF NOT EXISTS is_auto TINYINT(1) NOT NULL DEFAULT 0;
ALTER TABLE product_requests ADD COLUMN IF NOT EXISTS needed_by DATE NULL;
ALTER TABLE product_requests ADD COLUMN IF NOT EXISTS closed_at DATETIME NULL;
ALTER TABLE product_requests ADD COLUMN IF NOT EXISTS reject_reason TEXT NULL;
ALTER TABLE product_requests ADD COLUMN IF NOT EXISTS acted_by_user_id BIGINT NULL;
ALTER TABLE product_request_lines ADD COLUMN IF NOT EXISTS received_qty DECIMAL(14,3) NOT NULL DEFAULT 0;

-- 9.3 transfers and 9.9 delivery challan
CREATE TABLE IF NOT EXISTS stock_transfers (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  transfer_number VARCHAR(60) NOT NULL UNIQUE,
  challan_number VARCHAR(60) NOT NULL UNIQUE,
  request_id BIGINT NULL,
  from_location_id BIGINT NOT NULL,
  to_location_id BIGINT NOT NULL,
  transfer_kind VARCHAR(20) NOT NULL DEFAULT 'GOOD',
  status VARCHAR(40) NOT NULL,
  courier VARCHAR(120) NULL,
  tracking_number VARCHAR(120) NULL,
  remarks TEXT NULL,
  dispatched_by_user_id BIGINT NULL,
  dispatched_at DATETIME NULL,
  received_by_user_id BIGINT NULL,
  received_at DATETIME NULL,
  receive_remarks TEXT NULL,
  KEY idx_tr_to (to_location_id, status)
);
CREATE TABLE IF NOT EXISTS stock_transfer_lines (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  transfer_id BIGINT NOT NULL,
  request_line_id BIGINT NULL,
  product_id BIGINT NOT NULL,
  stock_status VARCHAR(20) NOT NULL DEFAULT 'OK',
  qty DECIMAL(14,3) NOT NULL,
  serial_no VARCHAR(120) NULL,
  received_qty DECIMAL(14,3) NULL,
  oldest_received_at DATETIME NULL,
  KEY idx_trl (transfer_id)
);

-- 9.8 GRN into a store (from plant / SAP STO / supplier)
CREATE TABLE IF NOT EXISTS stock_grns (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  grn_number VARCHAR(60) NOT NULL UNIQUE,
  location_id BIGINT NOT NULL,
  request_id BIGINT NULL,
  received_from VARCHAR(255) NOT NULL,
  reference_document VARCHAR(120) NOT NULL,
  remarks TEXT NULL,
  created_by_user_id BIGINT NULL,
  created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS stock_grn_lines (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  grn_id BIGINT NOT NULL,
  product_id BIGINT NOT NULL,
  qty DECIMAL(14,3) NOT NULL,
  serial_no VARCHAR(120) NULL
);

-- 9.7 MSL / HSL
CREATE TABLE IF NOT EXISTS stock_levels (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  location_id BIGINT NOT NULL,
  product_id BIGINT NOT NULL,
  msl DECIMAL(14,3) NOT NULL DEFAULT 0,
  hsl DECIMAL(14,3) NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  UNIQUE KEY uq_level (location_id, product_id)
);

-- 9.10 part code change request
ALTER TABLE partcode_change_request ADD COLUMN IF NOT EXISTS service_appointment_id BIGINT NULL;
ALTER TABLE partcode_change_request ADD COLUMN IF NOT EXISTS appointment_part_id BIGINT NULL;
ALTER TABLE partcode_change_request ADD COLUMN IF NOT EXISTS consumed_product_id BIGINT NULL;
ALTER TABLE partcode_change_request ADD COLUMN IF NOT EXISTS faulty_product_id BIGINT NULL;
ALTER TABLE partcode_change_request ADD COLUMN IF NOT EXISTS requested_by_user_id BIGINT NULL;
ALTER TABLE partcode_change_request ADD COLUMN IF NOT EXISTS remarks TEXT NULL;
ALTER TABLE service_appointment_parts ADD COLUMN IF NOT EXISTS faulty_part_code VARCHAR(100) NULL;
ALTER TABLE service_appointment_parts ADD COLUMN IF NOT EXISTS from_location_id BIGINT NULL;

-- lists
INSERT IGNORE INTO lov_types (code,name,module,source,is_system) VALUES
 ('STOCK_PLACE_TYPE','Kind of stock place','Inventory','Guide 9.1',1),
 ('STOCK_STATUS','Condition of stock','Inventory','Guide 9 / Repair sheet (OK, Faulty, BER, Scrap)',1),
 ('PR_STATUS','Product request status','Inventory','Guide 9.2',1),
 ('TRANSFER_STATUS','Product transfer status','Inventory','Guide 9.3',1),
 ('STOCK_TXN_TYPE','Kind of stock movement','Inventory','Guide 9',1),
 ('PCR_STATUS','Part code change request status','Inventory','Guide 9.10',1);
INSERT IGNORE INTO reference_values (domain_code,value_code,display_value,sequence_no,is_active,is_system) VALUES
 ('STOCK_PLACE_TYPE','PLANT','Plant',1,1,1),
 ('STOCK_PLACE_TYPE','MAIN_STORE','Main Store',2,1,1),
 ('STOCK_PLACE_TYPE','SCH_STORE','SCH Store',3,1,1),
 ('STOCK_PLACE_TYPE','ENGINEER','Engineer',4,1,1),
 ('STOCK_PLACE_TYPE','NRC','NRC (Repair Centre)',5,1,1),
 ('STOCK_PLACE_TYPE','REPAIR_ENGINEER','Repair Engineer',6,1,1),
 ('STOCK_STATUS','OK','OK',1,1,1),
 ('STOCK_STATUS','FAULTY','Faulty',2,1,1),
 ('STOCK_STATUS','BER','BER',3,1,1),
 ('STOCK_STATUS','SCRAP','Scrap',4,1,1),
 ('PR_STATUS','OPEN','Open',1,1,1),
 ('PR_STATUS','PARTLY_SENT','Partly Sent',2,1,1),
 ('PR_STATUS','SENT','Sent',3,1,1),
 ('PR_STATUS','CLOSED','Closed',4,1,1),
 ('PR_STATUS','REJECTED','Rejected',5,1,1),
 ('PR_STATUS','CANCELLED','Cancelled',6,1,1),
 ('TRANSFER_STATUS','IN_TRANSIT','In Transit',1,1,1),
 ('TRANSFER_STATUS','RECEIVED','Received',2,1,1),
 ('TRANSFER_STATUS','RECEIVED_SHORT','Received Short',3,1,1),
 ('STOCK_TXN_TYPE','OPENING','Opening stock',1,1,1),
 ('STOCK_TXN_TYPE','GRN','GRN',2,1,1),
 ('STOCK_TXN_TYPE','DISPATCH','Dispatch',3,1,1),
 ('STOCK_TXN_TYPE','RECEIPT','Receipt',4,1,1),
 ('STOCK_TXN_TYPE','CONSUMED','Used on service appointment',5,1,1),
 ('STOCK_TXN_TYPE','FAULTY_IN','Faulty part taken back',6,1,1),
 ('STOCK_TXN_TYPE','ADJUSTMENT','Adjustment',7,1,1),
 ('PCR_STATUS','PENDING','Pending',1,1,1),
 ('PCR_STATUS','APPROVED','Approved',2,1,1),
 ('PCR_STATUS','REJECTED','Rejected',3,1,1);

-- 9.10 approval: Main Store (Inventory Head) approves part code changes
INSERT IGNORE INTO workflow_types (code,name,object_type,module_key,status_field,submitted_status,approved_status,rejected_status,sent_back_status,on_reject,notify_on_complete,reminder_hours,source) VALUES
 ('PART_CODE_CHANGE','Part code change request','partcode_change_request','partcode_change_request','status','Pending','Approved','Rejected','Pending','Engineer explains / corrects','Engineer',48,'Guide 9.10');
INSERT IGNORE INTO workflow_definitions (workflow_code,object_type,stage_code,stage_name,sequence_no,approver_kind,approver_profile_id,status_on_approve,status_on_reject,same_area_only,is_active)
SELECT 'PART_CODE_CHANGE','partcode_change_request','STORE','Main Store (Inventory) approval',1,'PROFILE',p.id,'Approved','Rejected',0,1
  FROM user_profiles p WHERE p.name='Main Store (Inventory)'
   AND NOT EXISTS (SELECT 1 FROM workflow_definitions WHERE workflow_code='PART_CODE_CHANGE');
