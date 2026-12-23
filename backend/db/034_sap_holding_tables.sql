-- SAP holding tables: data from SAP waits here (loaded by Excel/CSV now, sent by SAP itself later) and ENGAGE works from it.
-- Each row keeps what SAP sent, when, from which load, and what ENGAGE did with it.

CREATE TABLE IF NOT EXISTS sap_feed_runs (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  feed VARCHAR(30) NOT NULL,
  source VARCHAR(20) NOT NULL,               -- Upload / SAP push
  file_name VARCHAR(255) NULL,
  rows_total INT NOT NULL DEFAULT 0,
  rows_applied INT NOT NULL DEFAULT 0,
  rows_not_matched INT NOT NULL DEFAULT 0,
  loaded_by VARCHAR(150) NULL,
  loaded_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY (feed, loaded_at)
);

CREATE TABLE IF NOT EXISTS sap_customers (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  customer_no VARCHAR(40) NOT NULL UNIQUE,
  name VARCHAR(255) NOT NULL,
  category VARCHAR(60) NULL,
  gst_no VARCHAR(30) NULL,
  address TEXT NULL,
  city VARCHAR(100) NULL,
  state VARCHAR(100) NULL,
  postal_code VARCHAR(20) NULL,
  phone VARCHAR(40) NULL,
  email VARCHAR(150) NULL,
  run_id BIGINT NULL, apply_status VARCHAR(40) NULL, apply_note VARCHAR(500) NULL, applied_at DATETIME NULL,
  engage_id BIGINT NULL, received_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS sap_materials (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  part_code VARCHAR(60) NOT NULL UNIQUE,
  description VARCHAR(500) NULL,
  price DECIMAL(14,2) NULL,
  unit_of_measure VARCHAR(20) NULL,
  product_family VARCHAR(100) NULL,
  product_sub_family VARCHAR(100) NULL,
  serialized TINYINT NULL,
  run_id BIGINT NULL, apply_status VARCHAR(40) NULL, apply_note VARCHAR(500) NULL, applied_at DATETIME NULL,
  engage_id BIGINT NULL, received_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS sap_dispatch (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  serial_no VARCHAR(100) NOT NULL UNIQUE,
  part_code VARCHAR(60) NOT NULL,
  customer_no VARCHAR(40) NULL,
  plant VARCHAR(40) NULL,
  dispatch_date DATE NOT NULL,
  sap_invoice_no VARCHAR(60) NULL,
  warranty_months INT NULL,
  run_id BIGINT NULL, apply_status VARCHAR(40) NULL, apply_note VARCHAR(500) NULL, applied_at DATETIME NULL,
  engage_id BIGINT NULL, received_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS sap_stock (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  plant VARCHAR(40) NOT NULL,
  storage_location VARCHAR(40) NOT NULL DEFAULT '',
  part_code VARCHAR(60) NOT NULL,
  qty DECIMAL(14,2) NOT NULL,
  stock_date DATE NOT NULL,
  engage_qty DECIMAL(14,2) NULL,             -- what ENGAGE showed when compared
  run_id BIGINT NULL, apply_status VARCHAR(40) NULL, apply_note VARCHAR(500) NULL, applied_at DATETIME NULL,
  engage_id BIGINT NULL, received_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY (plant, storage_location, part_code)
);

CREATE TABLE IF NOT EXISTS sap_documents_in (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  doc_kind VARCHAR(20) NOT NULL,             -- SAP_INBOUND_KIND: CHALLAN / INVOICE
  sap_doc_no VARCHAR(60) NOT NULL,
  doc_date DATE NOT NULL,
  reference VARCHAR(80) NOT NULL,            -- ENGAGE transfer number (challan) or case number (invoice)
  amount DECIMAL(14,2) NULL,
  run_id BIGINT NULL, apply_status VARCHAR(40) NULL, apply_note VARCHAR(500) NULL, applied_at DATETIME NULL,
  engage_id BIGINT NULL, received_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY (doc_kind, sap_doc_no)
);

CREATE TABLE IF NOT EXISTS sap_postings (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  reference VARCHAR(80) NOT NULL UNIQUE,     -- ENGAGE expense / visit / vendor invoice number
  sap_doc_no VARCHAR(60) NOT NULL,
  posting_date DATE NOT NULL,
  amount DECIMAL(14,2) NULL,
  run_id BIGINT NULL, apply_status VARCHAR(40) NULL, apply_note VARCHAR(500) NULL, applied_at DATETIME NULL,
  engage_id BIGINT NULL, received_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- SAP codes on ENGAGE records
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS gst_no VARCHAR(30) NULL;
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS sap_synced_at DATETIME NULL;
ALTER TABLE products ADD COLUMN IF NOT EXISTS sap_synced_at DATETIME NULL;
ALTER TABLE assets ADD COLUMN IF NOT EXISTS sap_invoice_no VARCHAR(60) NULL;
ALTER TABLE assets ADD COLUMN IF NOT EXISTS sap_synced_at DATETIME NULL;
ALTER TABLE locations ADD COLUMN IF NOT EXISTS sap_plant VARCHAR(40) NULL;
ALTER TABLE locations ADD COLUMN IF NOT EXISTS sap_storage_location VARCHAR(40) NULL;

INSERT IGNORE INTO reference_values (domain_code,value_code,display_value,sequence_no,is_active,is_system) VALUES
 ('SAP_FEED','CUSTOMERS','Customers',1,1,1),
 ('SAP_FEED','MATERIALS','Materials (parts and price)',2,1,1),
 ('SAP_FEED','DISPATCH','Dispatch (serial numbers)',3,1,1),
 ('SAP_FEED','STOCK','Stock at plant / stores',4,1,1),
 ('SAP_FEED','DOCUMENTS','Challans and invoices',5,1,1),
 ('SAP_FEED','POSTINGS','Postings (claims, expenses, vendor bills)',6,1,1),
 ('SAP_FEED_SOURCE','UPLOAD','Upload',1,1,1),
 ('SAP_FEED_SOURCE','PUSH','Sent by SAP',2,1,1),
 ('SAP_APPLY_STATUS','APPLIED','Applied',1,1,1),
 ('SAP_APPLY_STATUS','NOT_MATCHED','Not matched',2,1,1),
 ('SAP_APPLY_STATUS','MATCHES','Matches ENGAGE',3,1,1),
 ('SAP_APPLY_STATUS','DIFFERS','Differs from ENGAGE',4,1,1);
