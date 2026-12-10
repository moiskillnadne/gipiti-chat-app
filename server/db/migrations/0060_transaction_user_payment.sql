-- "How much has this account paid in total" (API keys need 500 RUB paid).
--
-- The read is, per request of the public API, a sum over one user's card
-- charges and refunds: "user_id = $1 AND type IN (...)". The existing
-- ("user_id", "created_at") index would read every row of the user, usage
-- debits included. This partial index covers only the four payment types, so
-- it stays small and the sum reads only what it adds up.
--
-- Additive. The migrator runs pending migrations in one transaction and the
-- build holds a SHARE lock on "Transaction" until it ends, which blocks charges;
-- with a lock timeout a deploy that cannot get the lock fails and is retried
-- instead of stalling them (as 0055 to 0057 do).
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "transaction_user_payment_idx" ON "Transaction" USING btree ("user_id") WHERE "Transaction"."type" IN ('subscription_purchase', 'subscription_renewal', 'topup_purchase', 'refund');
