-- Spend through API keys (GIPITI-278, PR 4 of 9).
--
-- "api_key_id" marks a usage debit made through an API key; null for the chat
-- and for credits. Deleting the key keeps the transaction. The partial index
-- serves "what did this key spend this month" and stays small because only key
-- traffic has the column set.
--
-- Additive. One statement adds the column together with its reference: a new
-- all-NULL column makes Postgres skip validating the foreign key, so the table
-- is not scanned.
ALTER TABLE "Transaction" ADD COLUMN IF NOT EXISTS "api_key_id" uuid CONSTRAINT "Transaction_api_key_id_ApiKey_id_fk" REFERENCES "public"."ApiKey"("id") ON DELETE set null;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "transaction_api_key_created_idx" ON "Transaction" USING btree ("api_key_id","created_at") WHERE "Transaction"."api_key_id" IS NOT NULL;
