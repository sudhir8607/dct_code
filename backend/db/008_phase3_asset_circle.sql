-- Phase 3: circle on asset (Manual Asset Creation Form asks for Circle Name)
ALTER TABLE assets ADD COLUMN IF NOT EXISTS circle_id BIGINT NULL;
ALTER TABLE assets ADD COLUMN IF NOT EXISTS created_manually_by_user_id BIGINT NULL;
