-- The account's setting for the search across past chats, kept on the account
-- memory row (no row means on). A memory of a project never reads it.
--
-- Additive: one column with a constant default, which does not rewrite the
-- table, and the previous deployment keeps inserting memories without naming
-- it. "Memory" is locked briefly; the lock timeout makes a deploy that cannot
-- get the lock fail and retry (as 0055 to 0078 do).
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
ALTER TABLE "Memory" ADD COLUMN IF NOT EXISTS "is_chat_search_enabled" boolean DEFAULT true NOT NULL;
