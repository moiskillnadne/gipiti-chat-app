-- The public API checks "does this account hold a subscription" on every
-- request: the latest "UserSubscription" row of a user by period
-- end. Migration 0037 dropped the plain "user_id" index, so that query had no
-- index of its own. This one serves
-- "user_id = $1 ORDER BY current_period_end DESC LIMIT 1".
--
-- Additive. The migrator runs pending migrations in one transaction; with a
-- lock timeout a deploy that cannot get the lock fails and is retried instead
-- of stalling payments (as 0055 to 0057 do).
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "user_subscription_user_period_end_idx" ON "UserSubscription" USING btree ("user_id","current_period_end" DESC);
