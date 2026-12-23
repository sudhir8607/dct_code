-- Who raised the record (used to let the owner submit it for approval)
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS created_by_user_id BIGINT NULL;
ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS created_by_user_id BIGINT NULL;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS created_by_user_id BIGINT NULL;
