-- Integrations: what the ids in a proposed change name, for the confirmation
-- card. And every connection reads its tool list again: tools with large input
-- schemas were left out of the lists stored so far.
--
-- Additive: one nullable column (no rewrite, a brief lock on
-- "IntegrationAction"); the lock timeout makes a deploy that cannot get it fail
-- and retry (as 0055 to 0068 do).
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
ALTER TABLE "IntegrationAction" ADD COLUMN IF NOT EXISTS "target_labels" jsonb;
--> statement-breakpoint
UPDATE "IntegrationConnection" SET "tools_read_at" = NULL;
