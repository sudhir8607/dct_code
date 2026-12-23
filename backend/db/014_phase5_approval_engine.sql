-- Phase 5: Approval engine (one engine for every approval)
-- Source: Approval_Rejection workflows sheet + Process Approval Hierarchy

-- One row per request type (the rule header)
CREATE TABLE IF NOT EXISTS workflow_types (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(80) NOT NULL UNIQUE,
  name VARCHAR(180) NOT NULL,
  object_type VARCHAR(100) NOT NULL,          -- table of the record, e.g. expenses
  module_key VARCHAR(100) NOT NULL,           -- screen / permission object, e.g. expense_management
  status_field VARCHAR(100) NULL,             -- column on the record that shows where the request is
  submitted_status VARCHAR(150) NULL,
  approved_status VARCHAR(150) NULL,          -- written when the last step approves
  rejected_status VARCHAR(150) NULL,
  sent_back_status VARCHAR(150) NULL,
  on_reject VARCHAR(150) NULL,                -- who gets it back (text from the sheet)
  notify_on_complete VARCHAR(150) NULL,
  reminder_hours INT NOT NULL DEFAULT 48,
  source VARCHAR(150) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP
);

-- Steps: reuse workflow_definitions (the old "Work Flow Rules" table)
ALTER TABLE workflow_definitions ADD COLUMN IF NOT EXISTS approver_kind VARCHAR(40) NULL;
ALTER TABLE workflow_definitions ADD COLUMN IF NOT EXISTS approver_profile_id BIGINT NULL;
ALTER TABLE workflow_definitions ADD COLUMN IF NOT EXISTS status_on_approve VARCHAR(150) NULL;
ALTER TABLE workflow_definitions ADD COLUMN IF NOT EXISTS status_on_reject VARCHAR(150) NULL;
ALTER TABLE workflow_definitions ADD COLUMN IF NOT EXISTS same_area_only TINYINT(1) NOT NULL DEFAULT 0;

-- Requests: reuse workflow_instances
ALTER TABLE workflow_instances ADD COLUMN IF NOT EXISTS current_seq INT NULL;
ALTER TABLE workflow_instances ADD COLUMN IF NOT EXISTS current_assignee_user_id BIGINT NULL;
ALTER TABLE workflow_instances ADD COLUMN IF NOT EXISTS record_label VARCHAR(255) NULL;
ALTER TABLE workflow_instances ADD COLUMN IF NOT EXISTS circle_id BIGINT NULL;
ALTER TABLE workflow_instances ADD COLUMN IF NOT EXISTS zone_id BIGINT NULL;
ALTER TABLE workflow_instances ADD COLUMN IF NOT EXISTS sch_user_id BIGINT NULL;
ALTER TABLE workflow_instances ADD COLUMN IF NOT EXISTS round_no INT NOT NULL DEFAULT 1;
ALTER TABLE workflow_instances ADD COLUMN IF NOT EXISTS assigned_at DATETIME NULL;
ALTER TABLE workflow_instances ADD COLUMN IF NOT EXISTS due_at DATETIME NULL;
ALTER TABLE workflow_instances ADD COLUMN IF NOT EXISTS last_reminder_at DATETIME NULL;
ALTER TABLE workflow_instances ADD COLUMN IF NOT EXISTS reminders_sent INT NOT NULL DEFAULT 0;
ALTER TABLE workflow_instances ADD COLUMN IF NOT EXISTS remarks TEXT NULL;

-- Timeline: reuse approval_history
ALTER TABLE approval_history ADD COLUMN IF NOT EXISTS instance_id BIGINT NULL;
ALTER TABLE approval_history ADD COLUMN IF NOT EXISTS step_name VARCHAR(150) NULL;
ALTER TABLE approval_history ADD COLUMN IF NOT EXISTS actor_user_id BIGINT NULL;
ALTER TABLE approval_history ADD COLUMN IF NOT EXISTS actor_name VARCHAR(180) NULL;
ALTER TABLE approval_history ADD COLUMN IF NOT EXISTS round_no INT NULL;

-- Lists
INSERT IGNORE INTO lov_types (code,name,module,source,is_system) VALUES
 ('APPROVER_KIND','Who approves a step','Approvals','Approval hierarchy',1),
 ('APPROVAL_STATUS','Approval request status','Approvals','Approval_Rejection sheet',1),
 ('APPROVAL_ACTION','Approval action','Approvals','Approval_Rejection sheet',1);
INSERT IGNORE INTO reference_values (domain_code,value_code,display_value,sequence_no,is_active,is_system,description) VALUES
 ('APPROVER_KIND','RECORD_SCH','SCH of the record / circle',1,1,1,'SCH on the case or visit, else the circle manager'),
 ('APPROVER_KIND','ZONAL_HEAD','Zonal Head (RSH) of the zone',2,1,1,'User with Zonal Head profile and the same zone'),
 ('APPROVER_KIND','PROFILE','Anyone with a profile',3,1,1,'e.g. HOD, Finance, Commercial, Main Store, Call Centre Head'),
 ('APPROVER_KIND','USER','A named user',4,1,1,NULL),
 ('APPROVAL_STATUS','PENDING','Pending',1,1,1,NULL),
 ('APPROVAL_STATUS','APPROVED','Approved',2,1,1,NULL),
 ('APPROVAL_STATUS','REJECTED','Rejected',3,1,1,NULL),
 ('APPROVAL_STATUS','SENT_BACK','Sent back',4,1,1,NULL),
 ('APPROVAL_STATUS','WITHDRAWN','Withdrawn',5,1,1,NULL),
 ('APPROVAL_ACTION','SUBMIT','Submitted',1,1,1,NULL),
 ('APPROVAL_ACTION','APPROVE','Approved',2,1,1,NULL),
 ('APPROVAL_ACTION','REJECT','Rejected',3,1,1,NULL),
 ('APPROVAL_ACTION','SEND_BACK','Sent back',4,1,1,NULL),
 ('APPROVAL_ACTION','RESUBMIT','Resubmitted',5,1,1,NULL),
 ('APPROVAL_ACTION','REMINDER','Reminder sent',6,1,1,NULL);
-- Claim statuses the sheet uses that were missing
INSERT IGNORE INTO reference_values (domain_code,value_code,display_value,sequence_no,is_active) VALUES
 ('SA_CLAIM_STATUS','PENDING_SCH','Pending with SCH',12,1),
 ('SA_CLAIM_STATUS','PENDING_RSH','Pending with RSH',13,1),
 ('SA_CLAIM_STATUS','PENDING_FINANCE','Pending with Finance',14,1),
 ('QUOTE_STATUS','PENDING_STORE','Pending with Store',15,1),
 ('QUOTE_STATUS','PENDING_COMMERCIAL','Pending with Commercial',16,1);

-- ---------------------------------------------------------------- the 9 rules from the sheet
INSERT IGNORE INTO workflow_types (code,name,object_type,module_key,status_field,submitted_status,approved_status,rejected_status,sent_back_status,on_reject,notify_on_complete,reminder_hours,source) VALUES
 ('SA_PAYOUT_ENGINEER','Engineer fixed pay-out (service appointment)','service_appointments','service_appointments','claim_status','Submitted','Approved By Finance','Rejected By SCH','To be Claimed','Back to engineer to resubmit','Engineer (notification to SCH)',48,'Approval_Rejection sheet'),
 ('SA_PAYOUT_SCH','SCH fixed pay-out','service_appointments','service_appointments','claim_status','Submitted','Approved By Finance','Rejected By RSH','To be Claimed','Back to SCH','SCH (notification to RSH)',48,'Approval_Rejection sheet'),
 ('EXPENSE_ENGINEER','Engineer normal expense','expenses','expense_management','status','Submitted','Approved by Finance','Rejected','Draft','Back to engineer','Engineer (notification to SCH)',48,'Approval_Rejection sheet'),
 ('EXPENSE_SCH','SCH normal expense','expenses','expense_management','status','Submitted','Approved by Finance','Rejected','Draft','Back to SCH','SCH (notification to RSH)',48,'Approval_Rejection sheet'),
 ('EXPENSE_CORE','Core team expense (RSH, Commercial Head, Inventory Head)','expenses','expense_management','status','Submitted','Approved by Finance','Rejected','Draft','Back to core team','Core team (notification to HOD)',48,'Approval_Rejection sheet'),
 ('EXPENSE_CC','Call centre expense','expenses','expense_management','status','Submitted','Approved by Finance','Rejected','Draft','Back to CC','CC team (notification to CC Head)',48,'Approval_Rejection sheet'),
 ('VENDOR_WCC_INVOICE','Vendor WCC / invoice','vendor_invoices','invoice','status','Submitted','Approved By Finance','Rejected By Commercial Head','Draft','Back to vendor','Vendor (notification to SCH)',72,'Approval_Rejection sheet'),
 ('SA_REVISIT','2nd service appointment request','service_appointments','service_appointments','revisit_status','Pending SCH Approval','Approved','Rejected','Rejected','Back to Customer Care','Customer Care (multiple SA)',24,'Approval_Rejection sheet + Approval Hierarchy'),
 ('PAID_REPAIR_QUOTE','Paid Repair quote','quotes','quotes','status','Submitted For Approval','Quote Sent','Rejected','Draft','Back to SCH / CC','SCH (notification to Customer Care)',24,'Approval_Rejection sheet + Paid Repair process');

INSERT IGNORE INTO workflow_definitions (workflow_code,object_type,stage_code,stage_name,sequence_no,approver_kind,approver_profile_id,status_on_approve,status_on_reject,same_area_only,is_active)
SELECT x.wf, x.obj, x.st, x.nm, x.seq, x.kind, p.id, x.ok, x.rej, x.area, 1 FROM (
 SELECT 'SA_PAYOUT_ENGINEER' wf,'service_appointments' obj,'SCH' st,'SCH approval' nm,1 seq,'RECORD_SCH' kind,NULL prof,'Approved By SCH' ok,'Rejected By SCH' rej,1 area UNION ALL
 SELECT 'SA_PAYOUT_ENGINEER','service_appointments','FINANCE','Finance approval',2,'PROFILE','Finance','Approved By Finance','Rejected By Finance',0 UNION ALL
 SELECT 'SA_PAYOUT_SCH','service_appointments','RSH','Zonal Head (RSH) approval',1,'ZONAL_HEAD',NULL,'Approved By RSH','Rejected By RSH',1 UNION ALL
 SELECT 'SA_PAYOUT_SCH','service_appointments','FINANCE','Finance approval',2,'PROFILE','Finance','Approved By Finance','Rejected By Finance',0 UNION ALL
 SELECT 'EXPENSE_ENGINEER','expenses','SCH','SCH (circle manager) approval',1,'RECORD_SCH',NULL,'Approved by Circle Manager','Rejected by Circle Manager',1 UNION ALL
 SELECT 'EXPENSE_ENGINEER','expenses','RSH','Zonal Head approval',2,'ZONAL_HEAD',NULL,'Approved by Zonal Manager','Rejected by Zonal Manager',1 UNION ALL
 SELECT 'EXPENSE_ENGINEER','expenses','FINANCE','Finance approval',3,'PROFILE','Finance','Approved by Finance','Rejected by Finance',0 UNION ALL
 SELECT 'EXPENSE_SCH','expenses','RSH','Zonal Head approval',1,'ZONAL_HEAD',NULL,'Approved by Zonal Manager','Rejected by Zonal Manager',1 UNION ALL
 SELECT 'EXPENSE_SCH','expenses','HOD','HOD approval',2,'PROFILE','HOD','Approved by HOD','Rejected by HOD',0 UNION ALL
 SELECT 'EXPENSE_SCH','expenses','FINANCE','Finance approval',3,'PROFILE','Finance','Approved by Finance','Rejected by Finance',0 UNION ALL
 SELECT 'EXPENSE_CORE','expenses','HOD','HOD approval',1,'PROFILE','HOD','Approved by HOD','Rejected by HOD',0 UNION ALL
 SELECT 'EXPENSE_CORE','expenses','FINANCE','Finance approval',2,'PROFILE','Finance','Approved by Finance','Rejected by Finance',0 UNION ALL
 SELECT 'EXPENSE_CC','expenses','CC_HEAD','Call Centre Head approval',1,'PROFILE','Call Centre Head','Approved by CC Head','Rejected by CC Head',0 UNION ALL
 SELECT 'EXPENSE_CC','expenses','FINANCE','Finance approval',2,'PROFILE','Finance','Approved by Finance','Rejected by Finance',0 UNION ALL
 SELECT 'VENDOR_WCC_INVOICE','vendor_invoices','SCH','SCH approval',1,'RECORD_SCH',NULL,'SCH Approved','Rejected',1 UNION ALL
 SELECT 'VENDOR_WCC_INVOICE','vendor_invoices','COMMERCIAL','Commercial approval',2,'PROFILE','Commercial','Approved By Commercial Head','Rejected By Commercial Head',0 UNION ALL
 SELECT 'VENDOR_WCC_INVOICE','vendor_invoices','FINANCE','Finance approval',3,'PROFILE','Finance','Approved By Finance','Rejected By Finance',0 UNION ALL
 SELECT 'SA_REVISIT','service_appointments','SCH','SCH approval',1,'RECORD_SCH',NULL,'Pending Zonal Head Approval','Rejected',1 UNION ALL
 SELECT 'SA_REVISIT','service_appointments','RSH','Zonal Head approval',2,'ZONAL_HEAD',NULL,'Approved','Rejected',1 UNION ALL
 SELECT 'PAID_REPAIR_QUOTE','quotes','STORE','Store (Inventory) approval',1,'PROFILE','Main Store (Inventory)','Approved by Store','Rejected by Store',0 UNION ALL
 SELECT 'PAID_REPAIR_QUOTE','quotes','COMMERCIAL','Commercial approval',2,'PROFILE','Commercial','Quote Sent','Rejected by Commercial',0
) x LEFT JOIN user_profiles p ON p.name = x.prof
WHERE NOT EXISTS (SELECT 1 FROM workflow_definitions d WHERE d.workflow_code = x.wf AND d.stage_code = x.st);

-- Columns the engine reads to find the area of a record
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS circle_id BIGINT NULL;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS zone_id BIGINT NULL;
ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS circle_id BIGINT NULL;
ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS sch_user_id BIGINT NULL;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS circle_id BIGINT NULL;
