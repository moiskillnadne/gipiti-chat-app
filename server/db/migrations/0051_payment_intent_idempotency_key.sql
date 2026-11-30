-- Idempotency key of "POST /api/v1/payment-intents" (roadmap Phase 5e, GIPITI-266).
--
-- The client sends an `Idempotency-Key` header; the intent made for it keeps the
-- key, so a retry or a double click with the same key finds the same row instead
-- of making a second one. The key is unique per user and lives as long as the row.
-- Intents made by the legacy routes and by the pay webhook (renewals) have no key,
-- and the partial index leaves them out.
--
-- Built without CONCURRENTLY because the Drizzle migrator wraps every migration
-- in a transaction (CREATE INDEX CONCURRENTLY cannot run inside one). Adding a
-- nullable column is a catalogue change, and building the index on a table as
-- small as "PaymentIntent" takes milliseconds under its SHARE lock.
--
-- Additive: a nullable column and a partial unique index on it.
ALTER TABLE "PaymentIntent" ADD COLUMN IF NOT EXISTS "idempotency_key" varchar(128);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "payment_intent_user_idempotency_key_idx" ON "PaymentIntent" USING btree ("user_id","idempotency_key") WHERE "PaymentIntent"."idempotency_key" IS NOT NULL;
