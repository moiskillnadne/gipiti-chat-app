-- Integrations: the question a service asks before it makes an approved change,
-- kept until the user picks one of its choices, and when a sent change ended.
--
-- Additive: two nullable columns (no rewrite, a brief lock on
-- "IntegrationAction"); the lock timeout makes a deploy that cannot get it fail
-- and retry (as 0055 to 0069 do).
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
ALTER TABLE "IntegrationAction" ADD COLUMN IF NOT EXISTS "service_prompt" jsonb;
--> statement-breakpoint
ALTER TABLE "IntegrationAction" ADD COLUMN IF NOT EXISTS "finished_at" timestamp;
