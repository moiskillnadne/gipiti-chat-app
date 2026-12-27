-- Integrations: what the ids in a proposed change name, for the confirmation
-- card, and the version of the rules a stored tool list was made with, so that
-- a list made by older rules (tools with large input schemas were left out) is
-- read again.
--
-- Additive: two columns, neither rewrites its table; the lock timeout makes a
-- deploy that cannot get a lock fail and retry (as 0055 to 0068 do).
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
ALTER TABLE "IntegrationAction" ADD COLUMN IF NOT EXISTS "target_labels" jsonb;
--> statement-breakpoint
ALTER TABLE "IntegrationConnection" ADD COLUMN IF NOT EXISTS "tools_rules_version" integer DEFAULT 0 NOT NULL;
