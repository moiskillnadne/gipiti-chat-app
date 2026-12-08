-- The usage table's "API" filter (GIPITI-278).
--
-- That filter lists one user's rows made through an API key, newest first, with
-- a count. The existing "transaction_api_key_created_idx" is on
-- ("api_key_id", "created_at") and has no "user_id", so the list and its count
-- would read every user's API rows. This partial index serves
-- "user_id = $1 AND api_key_id IS NOT NULL ORDER BY created_at DESC". It covers
-- only API rows, so it stays small.
--
-- Additive. The migrator runs pending migrations in one transaction and the
-- build holds a SHARE lock on "Transaction" until it ends, which blocks charges;
-- with a lock timeout a deploy that cannot get the lock fails and is retried
-- instead of stalling them (as 0055 and 0056 do).
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "transaction_user_api_created_idx" ON "Transaction" USING btree ("user_id","created_at") WHERE "Transaction"."api_key_id" IS NOT NULL;
