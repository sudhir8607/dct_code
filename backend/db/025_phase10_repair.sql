-- Phase 10: Faulty stock and Repair Centre (NRC)
-- Source: guide Phase 10, Repair Module Requirements.docx (incl. Problem Master, Customer Inventory IN/OUT formats, board positions),
-- NRC – Life Cycle Flow.pdf, CRM - Repair Module.xlsx, Approval sheet "Faulty Stock" (RO: Engineer → SCH → Main Store)

ALTER TABLE stock_serials ADD COLUMN IF NOT EXISTS is_refurbished TINYINT(1) NOT NULL DEFAULT 0;
ALTER TABLE stock_serials ADD COLUMN IF NOT EXISTS source VARCHAR(20) NULL;
ALTER TABLE stock_transfers ADD COLUMN IF NOT EXISTS document_type VARCHAR(30) NULL;

-- 10.2 customer material (not company stock): IN and OUT as per the formats in the requirement
ALTER TABLE customer_inventory ADD COLUMN IF NOT EXISTS account_id BIGINT NULL;
ALTER TABLE customer_inventory ADD COLUMN IF NOT EXISTS circle_id BIGINT NULL;
ALTER TABLE customer_inventory ADD COLUMN IF NOT EXISTS product_id BIGINT NULL;
ALTER TABLE customer_inventory ADD COLUMN IF NOT EXISTS location_id BIGINT NULL;
ALTER TABLE customer_inventory ADD COLUMN IF NOT EXISTS fault_reported TEXT NULL;
ALTER TABLE customer_inventory ADD COLUMN IF NOT EXISTS item_number VARCHAR(60) NULL;
ALTER TABLE customer_inventory ADD COLUMN IF NOT EXISTS dispatch_date DATE NULL;
ALTER TABLE customer_inventory ADD COLUMN IF NOT EXISTS dispatch_challan_no VARCHAR(120) NULL;
ALTER TABLE customer_inventory ADD COLUMN IF NOT EXISTS dispatch_docket_no VARCHAR(120) NULL;
ALTER TABLE customer_inventory ADD COLUMN IF NOT EXISTS created_by_user_id BIGINT NULL;
ALTER TABLE customer_inventory ADD COLUMN IF NOT EXISTS dispatched_by_user_id BIGINT NULL;

-- 10.8 bill of material: components of a product and where they sit on the board
CREATE TABLE IF NOT EXISTS product_bom (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  product_id BIGINT NOT NULL,
  component_product_id BIGINT NOT NULL,
  board_position VARCHAR(40) NOT NULL,
  qty DECIMAL(14,3) NOT NULL DEFAULT 1,
  UNIQUE KEY uq_bom (product_id, component_product_id, board_position)
);

-- 10.5 – 10.12 repair jobs (one per faulty serial at NRC, from the field or from a customer)
CREATE TABLE IF NOT EXISTS repair_jobs (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  job_number VARCHAR(60) NOT NULL UNIQUE,
  source VARCHAR(20) NOT NULL,
  product_id BIGINT NOT NULL,
  serial_no VARCHAR(120) NOT NULL,
  pca_part_code VARCHAR(100) NULL,
  customer_item_id BIGINT NULL,
  location_id BIGINT NOT NULL,
  case_id BIGINT NULL,
  account_id BIGINT NULL,
  circle_id BIGINT NULL,
  fault_reported TEXT NULL,
  received_at DATETIME NOT NULL,
  status VARCHAR(40) NOT NULL,
  round_no INT NOT NULL DEFAULT 1,
  assigned_user_id BIGINT NULL,
  assigned_at DATETIME NULL,
  fault_found VARCHAR(100) NULL,
  sub_fault VARCHAR(100) NULL,
  resolution TEXT NULL,
  repair_date DATE NULL,
  repair_result VARCHAR(20) NULL,
  repair_engineer_user_id BIGINT NULL,
  remarks TEXT NULL,
  qc_heat_run VARCHAR(20) NULL,
  qc_fault TEXT NULL,
  qc_rework TEXT NULL,
  qc_by_user_id BIGINT NULL,
  qc_at DATETIME NULL,
  final_status VARCHAR(20) NULL,
  final_at DATETIME NULL,
  sent_back_transfer_id BIGINT NULL,
  KEY idx_rj_status (status),
  KEY idx_rj_serial (serial_no)
);
CREATE TABLE IF NOT EXISTS repair_job_parts (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  repair_job_id BIGINT NOT NULL,
  round_no INT NOT NULL DEFAULT 1,
  component_product_id BIGINT NOT NULL,
  board_position VARCHAR(40) NULL,
  qty DECIMAL(14,3) NOT NULL,
  used_by_user_id BIGINT NULL,
  created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS repair_job_history (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  repair_job_id BIGINT NOT NULL,
  action VARCHAR(60) NOT NULL,
  from_status VARCHAR(40) NULL,
  to_status VARCHAR(40) NULL,
  remarks TEXT NULL,
  by_user_id BIGINT NULL,
  at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 10.13 BER re-issue (management approval) and 10.14 yearly scrapping (approval)
CREATE TABLE IF NOT EXISTS ber_reissue_requests (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  request_number VARCHAR(60) NOT NULL UNIQUE,
  location_id BIGINT NOT NULL,
  product_id BIGINT NOT NULL,
  serial_no VARCHAR(120) NOT NULL,
  reason TEXT NOT NULL,
  status VARCHAR(40) NOT NULL,
  requested_by_user_id BIGINT NULL,
  created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS scrap_batches (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  batch_number VARCHAR(60) NOT NULL UNIQUE,
  location_id BIGINT NOT NULL,
  scrap_year INT NOT NULL,
  item_count INT NOT NULL DEFAULT 0,
  total_value DECIMAL(14,2) NOT NULL DEFAULT 0,
  status VARCHAR(40) NOT NULL,
  remarks TEXT NULL,
  created_by_user_id BIGINT NULL,
  created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  scrapped_at DATETIME NULL
);
CREATE TABLE IF NOT EXISTS scrap_batch_lines (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  batch_id BIGINT NOT NULL,
  product_id BIGINT NOT NULL,
  serial_no VARCHAR(120) NULL,
  qty DECIMAL(14,3) NOT NULL,
  value DECIMAL(14,2) NOT NULL DEFAULT 0
);

-- lists
INSERT IGNORE INTO lov_types (code,name,module,source,is_system) VALUES
 ('REPAIR_JOB_STATUS','Repair job status','Repair','Guide 10.5 – 10.12',1),
 ('REPAIR_RESULT','Repair result','Repair','Guide 10.9 (OK / BER / Scrap)',1),
 ('HEAT_RUN','Heat run result','Repair','Guide 10.10',1),
 ('BOARD_POSITION','Position on the board','Repair','Repair Module Requirements (component replaced)',0),
 ('REPAIR_FAULT_SMR','Fault found – SMR / charger','Repair','Problem Master (Repair Module Requirements)',0),
 ('REPAIR_FAULT_PCA','Fault found – PCA','Repair','Problem Master (Repair Module Requirements)',0),
 ('REPAIR_SUB_FAULT','Sub fault','Repair','Problem Master (Repair Module Requirements)',0),
 ('APPROVAL_DOC_STATUS','Status of a document sent for approval','Repair','Guide 10.13 / 10.14',1);
INSERT IGNORE INTO reference_values (domain_code,value_code,display_value,sequence_no,is_active,is_system) VALUES
 ('REPAIR_JOB_STATUS','PENDING','Pending',1,1,1),
 ('REPAIR_JOB_STATUS','ASSIGNED','Assigned',2,1,1),
 ('REPAIR_JOB_STATUS','AWAITING_QC','Awaiting QC',3,1,1),
 ('REPAIR_JOB_STATUS','DONE','Repair Done',4,1,1),
 ('REPAIR_JOB_STATUS','SENT_BACK','Sent Back',5,1,1),
 ('REPAIR_JOB_STATUS','RETURNED_TO_CUSTOMER','Returned to Customer',6,1,1),
 ('REPAIR_RESULT','OK','OK',1,1,1),
 ('REPAIR_RESULT','BER','BER',2,1,1),
 ('REPAIR_RESULT','SCRAP','Scrap',3,1,1),
 ('HEAT_RUN','PASS','Pass',1,1,1),
 ('HEAT_RUN','FAIL','Fail',2,1,1),
 ('BOARD_POSITION','MBO','MBO (Motherboard)',1,1,0),
 ('BOARD_POSITION','DCDC_MBO','DCDC MBO (Motherboard)',2,1,0),
 ('BOARD_POSITION','PFC','PFC (Card)',3,1,0),
 ('BOARD_POSITION','DCDC','DCDC (Card)',4,1,0),
 ('BOARD_POSITION','PS','PS (Power Supply Card)',5,1,0),
 ('REPAIR_FAULT_SMR','BER','BER',1,1,0),
 ('REPAIR_FAULT_SMR','COMM_FAIL','Communication Fail',2,1,0),
 ('REPAIR_FAULT_SMR','DCDC_PROT_FAIL','DCDC Protection Circuit Fail',3,1,0),
 ('REPAIR_FAULT_SMR','DCDC_SECTION_FAIL','DCDC Section Fail',4,1,0),
 ('REPAIR_FAULT_SMR','TRACK_PCB_BURNT','Track /PCB Burnt',5,1,0),
 ('REPAIR_FAULT_SMR','FAN_FAIL','Fan Fail',6,1,0),
 ('REPAIR_FAULT_SMR','NFF','No Fault Found',7,1,0),
 ('REPAIR_FAULT_SMR','NGO','NGO',8,1,0),
 ('REPAIR_FAULT_SMR','NO_OP','NO/OP',9,1,0),
 ('REPAIR_FAULT_SMR','PFC_PROT_FAIL','PFC Protection Circuit Fail',10,1,0),
 ('REPAIR_FAULT_SMR','PFC_SECTION_FAIL','PFC Section Fail',11,1,0),
 ('REPAIR_FAULT_SMR','PHYSICAL','Physical Problem',12,1,0),
 ('REPAIR_FAULT_SMR','PS_TRACK_BURNT','Power Supply Track Burnt',13,1,0),
 ('REPAIR_FAULT_SMR','WATER_THIRD_PARTY','Water/Third Party case',14,1,0),
 ('REPAIR_FAULT_SMR','POWER_CABLE_BROKEN','Power Cable Broken',15,1,0),
 ('REPAIR_FAULT_PCA','ALARM_NOT_OK','Alarm not ok',1,1,0),
 ('REPAIR_FAULT_PCA','BER','BER',2,1,0),
 ('REPAIR_FAULT_PCA','COMM_FAIL','Communication Fail',3,1,0),
 ('REPAIR_FAULT_PCA','NFF','No Fault Found',4,1,0),
 ('REPAIR_FAULT_PCA','ETHERNET_LOGIN','Ethernet Log In Prob.',5,1,0),
 ('REPAIR_FAULT_PCA','ECN','ECN Implemant',6,1,0),
 ('REPAIR_FAULT_PCA','NFF2','NFF',7,1,0),
 ('REPAIR_FAULT_PCA','NGO','NGO',8,1,0),
 ('REPAIR_FAULT_PCA','NO_DRIVE','No Drive',9,1,0),
 ('REPAIR_FAULT_PCA','NO_OP','NO/OP',10,1,0),
 ('REPAIR_FAULT_PCA','OLD_VERSION','OLD Version',11,1,0),
 ('REPAIR_FAULT_PCA','PHYSICAL','Physical problem',12,1,0),
 ('REPAIR_FAULT_PCA','RECTIFIER_FAIL','Rectifier fail',13,1,0),
 ('REPAIR_FAULT_PCA','RESTART','Restart',14,1,0),
 ('REPAIR_FAULT_PCA','SW_PROBLEM','S/W Problem',15,1,0),
 ('REPAIR_FAULT_PCA','SUPPLY_LOAD','Supply Load',16,1,0),
 ('REPAIR_FAULT_PCA','TRACK_PCB_BURNT','Track/ PCB Burnt',17,1,0),
 ('REPAIR_FAULT_PCA','VOLT_CURRENT_CAL','Volt/ Current Calibration prb',18,1,0),
 ('APPROVAL_DOC_STATUS','PENDING','Pending Approval',1,1,1),
 ('APPROVAL_DOC_STATUS','APPROVED','Approved',2,1,1),
 ('APPROVAL_DOC_STATUS','REJECTED','Rejected',3,1,1);
INSERT IGNORE INTO reference_values (domain_code,value_code,display_value,sequence_no,is_active,is_system,parent_code) VALUES
 ('REPAIR_SUB_FAULT','SMR_OUTPUT_CONNECTOR','Output Connector Burnt',1,1,0,'TRACK_PCB_BURNT'),
 ('REPAIR_SUB_FAULT','SMR_TX_TRACK','Transformer TX Track Burnt',2,1,0,'TRACK_PCB_BURNT'),
 ('REPAIR_SUB_FAULT','SMR_CAN_TRACK','Can High/Low Track Burnt',3,1,0,'TRACK_PCB_BURNT'),
 ('REPAIR_SUB_FAULT','SMR_SHUNT_TRACK','Shunt Track Burnt',4,1,0,'TRACK_PCB_BURNT'),
 ('REPAIR_SUB_FAULT','SMR_HV_GND_TRACK','HV Gnd track Burnt',5,1,0,'TRACK_PCB_BURNT'),
 ('REPAIR_SUB_FAULT','SMR_TEMP_TRACK','Temperature senser Track Burnt',6,1,0,'TRACK_PCB_BURNT'),
 ('REPAIR_SUB_FAULT','PCA_CAN_UPPER','Can Upper Port',7,1,0,'COMM_FAIL'),
 ('REPAIR_SUB_FAULT','PCA_CAN_LOWER','Can Lower Port',8,1,0,'COMM_FAIL'),
 ('REPAIR_SUB_FAULT','PCA_RS485_UPPER','RS485 Upper Port',9,1,0,'COMM_FAIL'),
 ('REPAIR_SUB_FAULT','PCA_RS485_LOWER','RS485 Lower Port',10,1,0,'COMM_FAIL'),
 ('REPAIR_SUB_FAULT','PCA_ECN_YES','Yes',11,1,0,'ECN'),
 ('REPAIR_SUB_FAULT','PCA_ECN_DONE','Already Implemented',12,1,0,'ECN');
INSERT IGNORE INTO reference_values (domain_code,value_code,display_value,sequence_no,is_active,is_system) VALUES
 ('STOCK_TXN_TYPE','RETURN_ORDER','Return order',8,1,1),
 ('STOCK_TXN_TYPE','REPAIR_USE','Used in repair',9,1,1),
 ('STOCK_TXN_TYPE','REPAIR_RESULT','Repair result',10,1,1),
 ('STOCK_TXN_TYPE','BER_REISSUE','BER re-issued for repair',11,1,1),
 ('STOCK_TXN_TYPE','SCRAPPED','Scrapped',12,1,1);

-- approvals: BER re-issue by management (HOD, then Finance – inspection team Finance + R&D); scrap batch by HOD, then Finance
INSERT IGNORE INTO workflow_types (code,name,object_type,module_key,status_field,submitted_status,approved_status,rejected_status,sent_back_status,on_reject,notify_on_complete,reminder_hours,source) VALUES
 ('BER_REISSUE','BER item re-issued for repair','ber_reissue_requests','ber_reissue_requests','status','Pending Approval','Approved','Rejected','Pending Approval','Item stays BER','Main Store',48,'CRM - Repair Module.xlsx'),
 ('SCRAP_BATCH','Yearly scrapping','scrap_batches','scrap_batches','status','Pending Approval','Approved','Rejected','Pending Approval','Items stay in stock','Main Store',72,'NRC – Life Cycle Flow.pdf');
INSERT IGNORE INTO workflow_definitions (workflow_code,object_type,stage_code,stage_name,sequence_no,approver_kind,approver_profile_id,status_on_approve,status_on_reject,same_area_only,is_active)
SELECT x.wf, x.obj, x.st, x.nm, x.seq, 'PROFILE', p.id, x.ok, x.rej, 0, 1 FROM (
  SELECT 'BER_REISSUE' wf,'ber_reissue_requests' obj,'HOD' st,'Management (HOD) approval' nm,1 seq,'HOD' prof,'Pending Approval' ok,'Rejected' rej UNION ALL
  SELECT 'BER_REISSUE','ber_reissue_requests','FINANCE','Finance approval',2,'Finance','Approved','Rejected' UNION ALL
  SELECT 'SCRAP_BATCH','scrap_batches','HOD','HOD approval',1,'HOD','Pending Approval','Rejected' UNION ALL
  SELECT 'SCRAP_BATCH','scrap_batches','FINANCE','Finance approval',2,'Finance','Approved','Rejected'
) x JOIN user_profiles p ON p.name = x.prof
WHERE NOT EXISTS (SELECT 1 FROM workflow_definitions d WHERE d.workflow_code = x.wf AND d.stage_code = x.st);

-- NRC menu
INSERT INTO profile_navigation_permissions (profile_id, module_name, is_accessible)
SELECT p.id, 'repair', 1 FROM user_profiles p WHERE p.name IN ('Main Store (Inventory)','Repair Centre (NRC)')
ON DUPLICATE KEY UPDATE is_accessible=1;
