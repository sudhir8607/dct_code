-- Phase 13: Messages – in-app, SMS and email from one template master
-- Source: guide Phase 13, Messages sheet "Notification Messages" (Pratikshat / web notification / SMS / email per event)

ALTER TABLE users ADD COLUMN IF NOT EXISTS email VARCHAR(255) NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS mobile VARCHAR(20) NULL;
ALTER TABLE message_outbox ADD COLUMN IF NOT EXISTS recipient_user_id BIGINT NULL;
ALTER TABLE message_outbox ADD COLUMN IF NOT EXISTS event_code VARCHAR(60) NULL;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS link VARCHAR(255) NULL;

CREATE TABLE IF NOT EXISTS message_templates (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  event_code VARCHAR(60) NOT NULL,
  channel VARCHAR(10) NOT NULL,
  event_name VARCHAR(150) NOT NULL,
  subject VARCHAR(255) NULL,
  body TEXT NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  placeholders VARCHAR(255) NULL,
  source VARCHAR(150) NULL,
  updated_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_template (event_code, channel)
);

INSERT IGNORE INTO lov_types (code,name,module,source,is_system) VALUES ('MESSAGE_CHANNEL','Message channel','Messages','Messages sheet',1);
INSERT IGNORE INTO reference_values (domain_code,value_code,display_value,sequence_no,is_active,is_system) VALUES
 ('MESSAGE_CHANNEL','INAPP','In-app',1,1,1), ('MESSAGE_CHANNEL','SMS','SMS',2,1,1), ('MESSAGE_CHANNEL','EMAIL','Email',3,1,1);

-- wording from the sheet; <xxxxx> → {{record}}, <Initiator> → {{initiator}}, <Approver> → {{approver}}, <URL> → {{url}}
INSERT IGNORE INTO message_templates (event_code, channel, event_name, subject, body, is_active, placeholders, source) VALUES
 ('PR_CREATED','INAPP','Product request created','Product Request {{record}}','Product Request {{record}} for {{place}} initiated by {{initiator}}',1,'record, place, initiator, url','PR Creation'),
 ('PR_CREATED','SMS','Product request created',NULL,'Product Request {{record}} initiated by {{initiator}}. Click here {{url}}',1,'record, initiator, url','PR Creation'),
 ('PR_CREATED','EMAIL','Product request created','Product Request {{record}} initiated by {{initiator}}','Dear {{name}},\n\nProduct Request {{record}} for {{place}} has been initiated by {{initiator}}.\n\nOpen it here: {{url}}\n\nRegards,\nDCT Service',1,'name, record, place, initiator, url','PR Creation'),
 ('RETURN_ORDER','INAPP','Return order request','Return Order {{record}}','Return Order Request {{record}} initiated by {{initiator}}',1,'record, initiator','Return Order Request'),
 ('RETURN_ORDER','SMS','Return order request',NULL,'Return Order Request {{record}} initiated by {{initiator}}. Click here {{url}}',1,'record, initiator, url','Return Order Request'),
 ('EXPENSE_APPROVAL','INAPP','Expense sent for approval','Expense {{record}} for approval','Expense {{record}} has been sent to you for approval ({{step}})',1,'record, initiator, step','Approval for Expense'),
 ('EXPENSE_APPROVAL','SMS','Expense sent for approval',NULL,'Expense Request {{record}} initiated by {{initiator}}. Click here {{url}}',1,'record, initiator, url','Approval for Expense'),
 ('EXPENSE_REJECTED','INAPP','Expense rejected','Expense {{record}} rejected','Expense Request {{record}} rejected by {{approver}}: {{remarks}}',1,'record, approver, remarks','Rejection of Expense'),
 ('EXPENSE_REJECTED','SMS','Expense rejected',NULL,'Expense Request {{record}} rejected by {{approver}}. Click here {{url}}',1,'record, approver, url','Rejection of Expense'),
 ('EXPENSE_REJECTED','EMAIL','Expense rejected','Expense Request {{record}} rejected by {{approver}}','Dear {{name}},\n\nYour Expense Request {{record}} was rejected by {{approver}}.\nReason: {{remarks}}\n\nOpen it here: {{url}}\n\nRegards,\nDCT Service',1,'name, record, approver, remarks, url','Rejection of Expense'),
 ('GENERAL_EXPENSE_REJECTED','INAPP','General expense rejected','General expense {{record}} rejected','General Expense request for {{record}} rejected by {{approver}}: {{remarks}}',1,'record, approver, remarks','Rejection of Expense Request'),
 ('CASE_CREATED','INAPP','New case registered','New case {{record}}','New Case ID {{record}} registered – {{case_type}} ({{stage}})',1,'record, case_type, stage','Case Creation'),
 ('CASE_CREATED','SMS','New case registered',NULL,'New Case ID {{record}} registered. Click here {{url}}',0,'record, url','Case Creation (sheet: SMS NO)'),
 ('CASE_CREATED','EMAIL','New case registered','New Case ID {{record}} registered','Dear User,\n\nThe following case has been auto-assigned to your team. The case needs to be resolved within our standard service levels.\n\nCase: {{record}}\nType: {{case_type}}\nSite: {{site}}\nProduct: {{product}}\nProblem: {{problem}}\n\nOpen it here: {{url}}\n\nRegards,\nDCT Service',1,'record, case_type, site, product, problem, url','Case Creation'),
 ('SA_ASSIGNED','INAPP','Service appointment assigned','Service appointment {{record}}','Service appointment {{record}} assigned for your action – case {{case_number}}',1,'record, case_number','Service Appointment Assignment'),
 ('SA_ASSIGNED','SMS','Service appointment assigned',NULL,'Dear {{name}}, service appointment {{record}} assigned for your action. Click here {{url}}',1,'name, record, url','Service Appointment Assignment'),
 ('SA_APPROVAL','INAPP','Service appointment for approval','Service appointment {{record}} for approval','Service appointment {{record}} received for your approval ({{step}})',1,'record, step','Approval for Service Appointment'),
 ('SA_APPROVAL','EMAIL','Service appointment for approval','Service appointment {{record}} received for your approval','Dear User,\n\n{{initiator}} has requested your approval for Service appointment {{record}}.\n\nOpen it here: {{url}}\n\nRegards,\nDCT Service',1,'initiator, record, url','Approval for Service Appointment'),
 ('SA_CLAIM_REJECTED','INAPP','Service appointment claim rejected','Claim rejected – {{record}}','Expense claimed for service appointment {{record}} rejected by {{approver}}: {{remarks}}',1,'record, approver, remarks','Rejection of Service Appointment'),
 ('ADDITIONAL_SA_REQUEST','INAPP','Additional service appointment requested','2nd visit request – case {{case_number}}','Request for additional service appointment received for case {{case_number}}',1,'case_number, record','Additional Service Request'),
 ('ADDITIONAL_SA_REQUEST','SMS','Additional service appointment requested',NULL,'Request for additional service appointment received against case {{case_number}}. Click here {{url}}',1,'case_number, url','Additional Service Request'),
 ('ADDITIONAL_SA_REQUEST','EMAIL','Additional service appointment requested','Request for additional service appointment against case {{case_number}}','Dear User,\n\n{{initiator}} has requested an additional service appointment against case {{case_number}}.\n\nOpen it here: {{url}}\n\nRegards,\nDCT Service',1,'initiator, case_number, url','Additional Service Request'),
 ('ADDITIONAL_SA_REJECTED','INAPP','Additional service appointment rejected','2nd visit rejected – case {{case_number}}','Request for additional service appointment for case {{case_number}} rejected by {{approver}}: {{remarks}}',1,'case_number, approver, remarks','Additional Service Request Rejection'),
 ('ADDITIONAL_SA_REJECTED','SMS','Additional service appointment rejected',NULL,'Request for additional service appointment for case {{case_number}} rejected by {{approver}}. Click here {{url}}',1,'case_number, approver, url','Additional Service Request Rejection'),
 ('QUOTE_APPROVED','INAPP','Quotation approved (to CC)','Quote approved – {{record}}','Quote {{record}} for case {{case_number}} is approved – send it to the customer.',1,'record, case_number','Quotation Approval (separately to CC)'),
 ('QUOTE_REJECTED','INAPP','Quotation rejected (to CC)','Quote rejected – {{record}}','Quote {{record}} for case {{case_number}} was rejected: {{remarks}}. Change it and resubmit.',1,'record, case_number, remarks','Quotation Rejection (separately to CC)'),
 ('DRAFT_CASE','INAPP','Draft complaint for the site engineer','Draft complaint {{record}}','New draft complaint for {{site}}. CC will connect you on call; accept to log it or ignore.',1,'record, site','Guide 13.5'),
 ('DRAFT_CASE','SMS','Draft complaint for the site engineer',NULL,'Draft complaint {{record}} for site {{site}}. CC will call you. Accept or ignore: {{url}}',1,'record, site, url','Guide 13.5'),
 ('APPROVAL_NEEDED','INAPP','Any other approval waiting','Approval needed: {{rule}}','{{record}} is waiting for your approval ({{step}}).',1,'rule, record, step','Approval engine (Phase 5)'),
 ('APPROVAL_DONE','INAPP','Any other approval finished','{{outcome}}: {{rule}}','{{record}}: {{outcome}}. {{remarks}}',1,'rule, record, outcome, remarks','Approval engine (Phase 5)');

INSERT INTO profile_navigation_permissions (profile_id, module_name, is_accessible)
SELECT p.id, 'message_templates', 1 FROM user_profiles p WHERE p.name='System Administrator'
ON DUPLICATE KEY UPDATE is_accessible=1;
