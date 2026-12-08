-- API keys for the public OpenAI-compatible API (GIPITI-278, PR 1 of 9).
--
-- A user issues keys in the account; a key is shown once and only its SHA-256
-- is stored ("key_hash", unique). "key_prefix" and "key_last4" let the list
-- show a masked key. A key is never deleted by the app: it is marked revoked,
-- so spend history and audit stay readable. "spend_limit_minor" is a monthly
-- limit in minor units of the user's currency.
--
-- Additive: a new table and indexes on it. Nothing reads it yet.
CREATE TABLE IF NOT EXISTS "ApiKey" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" varchar(64) NOT NULL,
	"key_hash" varchar(64) NOT NULL,
	"key_prefix" varchar(16) NOT NULL,
	"key_last4" varchar(4) NOT NULL,
	"spend_limit_minor" bigint,
	"expires_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"last_used_at" timestamp,
	"revoked_at" timestamp,
	"revoked_reason" varchar(32)
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "ApiKey" ADD CONSTRAINT "ApiKey_user_id_User_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."User"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "api_key_key_hash_idx" ON "ApiKey" USING btree ("key_hash");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "api_key_user_id_idx" ON "ApiKey" USING btree ("user_id");
