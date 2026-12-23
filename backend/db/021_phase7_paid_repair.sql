-- Phase 7: Paid Repair – quote to invoice
-- Source: guide Phase 7, Paid Repair Process.pdf, Stages_Status sheet (Paid Repair rows), Messages sheet (Quotation e-mail)

-- price book entries (price of each product in each price book)
CREATE TABLE IF NOT EXISTS price_book_entries (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  price_book_id BIGINT NOT NULL,
  product_id BIGINT NOT NULL,
  unit_price DECIMAL(14,2) NOT NULL,
  tax_percent DECIMAL(5,2) NOT NULL DEFAULT 18.00,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_pbe (price_book_id, product_id)
);

-- quote lines
CREATE TABLE IF NOT EXISTS quote_lines (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  quote_id BIGINT NOT NULL,
  line_no INT NOT NULL,
  product_id BIGINT NULL,
  part_code VARCHAR(100) NULL,
  description VARCHAR(500) NULL,
  line_type VARCHAR(40) NOT NULL DEFAULT 'PART',
  quantity DECIMAL(14,3) NOT NULL DEFAULT 1,
  unit_price DECIMAL(14,2) NOT NULL DEFAULT 0,
  tax_percent DECIMAL(5,2) NOT NULL DEFAULT 18.00,
  line_amount DECIMAL(14,2) NOT NULL DEFAULT 0,
  tax_amount DECIMAL(14,2) NOT NULL DEFAULT 0,
  KEY idx_ql_quote (quote_id)
);

ALTER TABLE quotes ADD COLUMN IF NOT EXISTS price_book_id BIGINT NULL;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS template_id BIGINT NULL;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS valid_until DATE NULL;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS sub_total DECIMAL(14,2) NULL;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS tax_total DECIMAL(14,2) NULL;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS sent_at DATETIME NULL;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS sent_to_email VARCHAR(255) NULL;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS sent_by_user_id BIGINT NULL;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS reminder45_at DATETIME NULL;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS reminder60_at DATETIME NULL;

ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS account_id BIGINT NULL;
ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS circle_id BIGINT NULL;
ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS sch_user_id BIGINT NULL;
ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS created_by_user_id BIGINT NULL;
ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS closed_at DATETIME NULL;
ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS closed_by_user_id BIGINT NULL;
ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS lost_reason TEXT NULL;
ALTER TABLE opportunities ADD COLUMN IF NOT EXISTS po_amount DECIMAL(14,2) NULL;

-- 7.10 three-month rule: a repeat case is linked to the earlier paid repair
ALTER TABLE cases ADD COLUMN IF NOT EXISTS parent_case_id BIGINT NULL;

-- simple outbox: messages waiting to be sent (sending is set up in Phase 13)
CREATE TABLE IF NOT EXISTS message_outbox (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  channel VARCHAR(20) NOT NULL,
  to_address VARCHAR(255) NOT NULL,
  subject VARCHAR(500) NULL,
  body MEDIUMTEXT NULL,
  template_code VARCHAR(100) NULL,
  object_type VARCHAR(100) NULL,
  object_id BIGINT NULL,
  status VARCHAR(40) NOT NULL DEFAULT 'Queued',
  attempts INT NOT NULL DEFAULT 0,
  last_error TEXT NULL,
  created_by_user_id BIGINT NULL,
  created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  sent_at DATETIME NULL,
  KEY idx_outbox_status (status)
);

-- lists
INSERT IGNORE INTO lov_types (code,name,module,source,is_system) VALUES
 ('QUOTE_LINE_TYPE','Kind of quote line','Paid Repair','Guide 7.2',1),
 ('OPP_LOST_REASON','Why the work order was not received','Paid Repair','Guide 7.8',0);
INSERT IGNORE INTO reference_values (domain_code,value_code,display_value,sequence_no,is_active,is_system) VALUES
 ('QUOTE_LINE_TYPE','PART','Part / material',1,1,1),
 ('QUOTE_LINE_TYPE','SERVICE','Service / labour',2,1,1),
 ('QUOTE_LINE_TYPE','TRAVEL','Travel / freight',3,1,1),
 ('OPP_LOST_REASON','PRICE','Price not accepted',1,1,0),
 ('OPP_LOST_REASON','NO_RESPONSE','No response from customer',2,1,0),
 ('OPP_LOST_REASON','OWN_REPAIR','Customer repaired elsewhere',3,1,0),
 ('OPP_LOST_REASON','OTHER','Other',9,1,0);
UPDATE reference_values SET is_system=1 WHERE domain_code IN ('QUOTE_STATUS','OPPORTUNITY_STAGE','OPPORTUNITY_STATUS');

-- quote approval statuses (sheet: Approved/Rejected by Store, Approved/Rejected by Commercial)
UPDATE workflow_types SET submitted_status='Submitted For Approval', approved_status='Approved by Commercial',
       rejected_status='Rejected by Store', sent_back_status='Draft', on_reject='Back to CC / SCH to change and resubmit'
 WHERE code='PAID_REPAIR_QUOTE';
UPDATE workflow_definitions SET status_on_approve='Approved by Commercial', status_on_reject='Rejected by Commercial'
 WHERE workflow_code='PAID_REPAIR_QUOTE' AND stage_code='COMMERCIAL';
UPDATE workflow_definitions SET status_on_approve='Approved by Store', status_on_reject='Rejected by Store'
 WHERE workflow_code='PAID_REPAIR_QUOTE' AND stage_code='STORE';

-- every product is in the standard price book at its list price
INSERT IGNORE INTO price_book_entries (price_book_id, product_id, unit_price, tax_percent)
SELECT pb.id, p.id, COALESCE(p.price,0), 18.00 FROM products p
  JOIN (SELECT id FROM price_books WHERE is_standard=1 ORDER BY id LIMIT 1) pb;
