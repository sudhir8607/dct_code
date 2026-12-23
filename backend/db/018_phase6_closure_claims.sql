-- Phase 6: Case closure and claims
-- Source: guide Phase 6, "SA_Case - Stages_Status" sheet, approval hierarchy rows "Case - SA Approval / Closure Approval / Normal Payout"

-- 6.1 two decisions on each visit: the service (work) and the claim (payment)
ALTER TABLE service_appointments ADD COLUMN IF NOT EXISTS service_review_status VARCHAR(80) NULL;
ALTER TABLE service_appointments ADD COLUMN IF NOT EXISTS service_reviewed_by_user_id BIGINT NULL;
ALTER TABLE service_appointments ADD COLUMN IF NOT EXISTS service_reviewed_at DATETIME NULL;
ALTER TABLE service_appointments ADD COLUMN IF NOT EXISTS service_review_remarks TEXT NULL;
-- 6.3 / 6.4 fixed or normal pay-out
ALTER TABLE service_appointments ADD COLUMN IF NOT EXISTS payout_type VARCHAR(80) NULL;
ALTER TABLE service_appointments ADD COLUMN IF NOT EXISTS claim_expense_id BIGINT NULL;
ALTER TABLE service_appointments ADD COLUMN IF NOT EXISTS claim_submitted_at DATETIME NULL;
-- posting in SAP (payment itself happens in SAP)
ALTER TABLE service_appointments ADD COLUMN IF NOT EXISTS sap_document_no VARCHAR(80) NULL;
ALTER TABLE service_appointments ADD COLUMN IF NOT EXISTS sap_posted_at DATETIME NULL;
ALTER TABLE service_appointments ADD COLUMN IF NOT EXISTS sap_posted_by_user_id BIGINT NULL;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS sap_document_no VARCHAR(80) NULL;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS sap_posted_at DATETIME NULL;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS sap_posted_by_user_id BIGINT NULL;

-- 6.5 closure: invoiced cases (documents → invoice) and not-invoiced cases (parts → free-of-charge billing)
ALTER TABLE cases ADD COLUMN IF NOT EXISTS closed_at DATETIME NULL;
ALTER TABLE cases ADD COLUMN IF NOT EXISTS document_remarks TEXT NULL;
ALTER TABLE cases ADD COLUMN IF NOT EXISTS invoice_number VARCHAR(80) NULL;
ALTER TABLE cases ADD COLUMN IF NOT EXISTS invoice_date DATE NULL;
ALTER TABLE cases ADD COLUMN IF NOT EXISTS invoiced_by_user_id BIGINT NULL;
ALTER TABLE cases ADD COLUMN IF NOT EXISTS invoiced_at DATETIME NULL;
ALTER TABLE cases ADD COLUMN IF NOT EXISTS foc_status VARCHAR(80) NULL;
ALTER TABLE cases ADD COLUMN IF NOT EXISTS foc_document_no VARCHAR(80) NULL;
ALTER TABLE cases ADD COLUMN IF NOT EXISTS foc_billed_at DATETIME NULL;
ALTER TABLE cases ADD COLUMN IF NOT EXISTS foc_billed_by_user_id BIGINT NULL;

-- Lists
INSERT IGNORE INTO lov_types (code,name,module,source,is_system) VALUES
 ('SERVICE_REVIEW','SCH decision on the work of a visit','Service','Approval hierarchy: Case - SA Approval',1),
 ('PAYOUT_TYPE','How the engineer is paid for a visit','Service','Guide 6.3 / 6.4',1),
 ('FOC_STATUS','Free-of-charge billing of parts','Closure','Guide 6.5',1);
INSERT IGNORE INTO reference_values (domain_code,value_code,display_value,sequence_no,is_active,is_system,description) VALUES
 ('SERVICE_REVIEW','PENDING','Pending SCH Review',1,1,1,NULL),
 ('SERVICE_REVIEW','ACCEPTED','Accepted',2,1,1,NULL),
 ('SERVICE_REVIEW','REJECTED','Rejected - resubmit',3,1,1,'Engineer corrects the report and resubmits'),
 ('PAYOUT_TYPE','FIXED','Fixed pay-out',1,1,1,'Job in the engineer''s own circle: claim starts by itself'),
 ('PAYOUT_TYPE','NORMAL','Normal pay-out (Expenses)',2,1,1,'Job outside own circle: engineer claims in Expenses'),
 ('PAYOUT_TYPE','VENDOR','Vendor (annexure)',3,1,1,'Vendor engineer: paid through WCC / annexure'),
 ('PAYOUT_TYPE','NONE','No pay-out',4,1,1,'e.g. fixed on phone'),
 ('FOC_STATUS','PENDING','Pending FOC Billing',1,1,1,NULL),
 ('FOC_STATUS','BILLED','FOC Billed',2,1,1,NULL),
 ('FOC_STATUS','NOT_NEEDED','No parts used',3,1,1,NULL),
 ('APPROVAL_STATUS','CLOSED','Closed',6,1,1,'Ended without payment (Non Payable)'),
 ('SA_CLAIM_STATUS','CLAIM_IN_EXPENSES','Claim in Expenses',15,1,1,'Normal pay-out: the claim is an expense');

-- the sheet calls the claim of a completed visit "Claimed"
UPDATE workflow_types SET submitted_status='Claimed', sent_back_status='Rejected By SCH' WHERE code='SA_PAYOUT_ENGINEER';
UPDATE workflow_types SET submitted_status='Claimed', sent_back_status='Rejected By RSH' WHERE code='SA_PAYOUT_SCH';
UPDATE reference_values SET is_system=1 WHERE domain_code IN ('SA_CLAIM_STATUS','CASE_STAGE','CASE_STATUS');
