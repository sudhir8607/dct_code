-- Phase 15: SAP link – every document that must reach SAP waits in one queue
-- Source: guide Phase 15; Inventory doc "STO creation is done in CRM manually and auto action performs for SAP through integration",
-- "GRN is done in CRM manually and auto action performs for SAP", "Delivery challan, Invoice are done in SAP – PDF can be downloaded from CRM".

CREATE TABLE IF NOT EXISTS sap_documents (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  doc_type VARCHAR(40) NOT NULL,
  object_type VARCHAR(60) NOT NULL,
  object_id BIGINT NOT NULL,
  reference VARCHAR(120) NULL,
  payload JSON NULL,
  status VARCHAR(60) NOT NULL,
  attempts INT NOT NULL DEFAULT 0,
  last_error TEXT NULL,
  sap_document_no VARCHAR(120) NULL,
  sent_at DATETIME NULL,
  posted_at DATETIME NULL,
  posted_by VARCHAR(150) NULL,
  remarks VARCHAR(500) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_sap_doc (doc_type, object_type, object_id),
  KEY ix_sap_status (status)
);

INSERT IGNORE INTO lov_types (code,name,module,source,is_system) VALUES
 ('SAP_DOC_TYPE','Document sent to SAP','SAP link','Guide 15.1-15.4',1),
 ('SAP_SYNC_STATUS','SAP link status','SAP link','Guide Phase 15',1),
 ('SAP_INBOUND_KIND','Document from SAP','SAP link','Guide 15.5',1);
INSERT IGNORE INTO reference_values (domain_code,value_code,display_value,sequence_no,is_active,is_system) VALUES
 ('SAP_DOC_TYPE','STO','Stock transfer order',1,1,1),
 ('SAP_DOC_TYPE','STO_RECEIPT','Stock transfer receipt',2,1,1),
 ('SAP_DOC_TYPE','GRN','Goods receipt (GRN)',3,1,1),
 ('SAP_DOC_TYPE','REPAIR_CONSUMPTION','Parts used in repair',4,1,1),
 ('SAP_DOC_TYPE','CLAIM_VISIT','Visit claim (fixed pay-out)',5,1,1),
 ('SAP_DOC_TYPE','CLAIM_EXPENSE','Expense claim',6,1,1),
 ('SAP_DOC_TYPE','VENDOR_INVOICE','Vendor invoice',7,1,1),
 ('SAP_SYNC_STATUS','WAITING','Waiting for SAP connection',1,1,1),
 ('SAP_SYNC_STATUS','QUEUED','Queued',2,1,1),
 ('SAP_SYNC_STATUS','POSTED','Posted in SAP',3,1,1),
 ('SAP_SYNC_STATUS','FAILED','Failed – will retry',4,1,1),
 ('SAP_SYNC_STATUS','SKIPPED','Not needed (done by hand)',5,1,1),
 ('SAP_INBOUND_KIND','CHALLAN','Delivery challan',1,1,1),
 ('SAP_INBOUND_KIND','INVOICE','Invoice',2,1,1);

INSERT INTO profile_navigation_permissions (profile_id, module_name, is_accessible)
SELECT p.id, 'sap_link', 1 FROM user_profiles p WHERE p.name IN ('System Administrator','Finance','Main Store (Inventory)')
ON DUPLICATE KEY UPDATE is_accessible=1;
