-- One charge per gateway generation (GIPITI-278).
--
-- A charge through the public API carries the gateway's generation id as its
-- reference. A settlement that is retried (a lost response, a crash after the
-- insert) must not charge the same generation twice, so the pair is unique for
-- this reference type only. The chat writes other reference types and is not
-- touched; the index covers only the rows of API traffic, so it stays small.
--
-- Additive. The migrator runs pending migrations in one transaction and the
-- build holds a SHARE lock on "Transaction" until it ends, which blocks charges;
-- with a lock timeout a deploy that cannot get the lock fails and is retried
-- instead of stalling them (as 0055 does).
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "transaction_generation_reference_unique_idx" ON "Transaction" USING btree ("reference_type","reference_id") WHERE "Transaction"."reference_type" = 'gateway_generation';
