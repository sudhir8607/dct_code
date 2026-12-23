-- Phase 12: Vendor claims – WCC / annexure → approval → GRN / service entry → invoice → SAP
-- Source: guide Phase 12, Exicom CRM - Approval_Rejection_Flow.xlsx (Vendor WCC_Invoice: SCH → Commercial → Finance, "Hard copy submission to Finance",
-- vendor resubmission), Process Approval Hierarchy (Annexure Management), NEW CRM GL CODE.xlsx (Vendor - WCC GL codes)

ALTER TABLE wcc_headers ADD COLUMN IF NOT EXISTS vendor_user_id BIGINT NULL;
ALTER TABLE wcc_headers ADD COLUMN IF NOT EXISTS total_amount DECIMAL(14,2) NOT NULL DEFAULT 0;
ALTER TABLE wcc_headers ADD COLUMN IF NOT EXISTS gl_code_id BIGINT NULL;
ALTER TABLE wcc_lines ADD COLUMN IF NOT EXISTS case_id BIGINT NULL;

ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS vendor_user_id BIGINT NULL;
ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS gl_code_id BIGINT NULL;
ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS total_amount DECIMAL(14,2) NULL;
ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS tds_amount DECIMAL(14,2) NULL;
ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS net_payable DECIMAL(14,2) NULL;
ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS invoice_attachment_id BIGINT NULL;
ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS tds_certificate_attachment_id BIGINT NULL;
ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS service_entry_sheet_no VARCHAR(80) NULL;
ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS migo_reference VARCHAR(80) NULL;
ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS service_entry_number VARCHAR(80) NULL;
ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS grn_date DATE NULL;
ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS grn_by_user_id BIGINT NULL;
ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS hard_copy_received TINYINT(1) NOT NULL DEFAULT 0;
ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS hard_copy_received_at DATETIME NULL;
ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS sap_posted_at DATETIME NULL;
ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS sap_posted_by_user_id BIGINT NULL;

ALTER TABLE service_appointments ADD COLUMN IF NOT EXISTS wcc_id BIGINT NULL;

-- which GL account each WCC type is booked to
ALTER TABLE reference_values ADD COLUMN IF NOT EXISTS extra_value VARCHAR(100) NULL;
UPDATE reference_values SET extra_value='800287' WHERE domain_code='WCC_TYPE' AND value_code='WCC_AMC';
UPDATE reference_values SET extra_value='800278' WHERE domain_code='WCC_TYPE' AND value_code='WCC_I_C_ESC_ODC';
UPDATE reference_values SET extra_value='800353' WHERE domain_code='WCC_TYPE' AND value_code='WCC_UPGRADATION';
UPDATE reference_values SET extra_value='800319' WHERE domain_code='WCC_TYPE' AND value_code='WCC_UW_MAN';
UPDATE reference_values SET extra_value='800121' WHERE domain_code='WCC_TYPE' AND value_code='WCC_OOW';

INSERT IGNORE INTO reference_values (domain_code,value_code,display_value,sequence_no,is_active,is_system) VALUES
 ('VENDOR_INVOICE_STATUS','POSTED_IN_SAP','Posted in SAP',20,1,1),
 ('SA_CLAIM_STATUS','IN_WCC','In WCC / annexure',20,1,1);

-- Vendor screen for vendors; SCH / Commercial / Finance see it too
INSERT INTO profile_navigation_permissions (profile_id, module_name, is_accessible)
SELECT p.id, 'vendor_claims', 1 FROM user_profiles p WHERE p.name IN ('Vendor','Service Centre Head (SCH)','Commercial','Finance')
ON DUPLICATE KEY UPDATE is_accessible=1;
