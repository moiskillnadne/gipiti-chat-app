-- GIPITI's letters after an address is confirmed: what is known about each
-- account, the consents to the tips by mail and the log of sends.
--
-- Additive: three new tables only, so the previous deployment is not affected.
-- The foreign keys take a brief lock on "User"; the lock timeout makes a deploy
-- that cannot get it fail and retry (as 0076 does).
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
-- One row per account that has a confirmed address.
CREATE TABLE IF NOT EXISTS "EmailState" (
	"user_id" uuid PRIMARY KEY NOT NULL CONSTRAINT "EmailState_user_id_User_id_fk" REFERENCES "public"."User"("id") ON DELETE cascade,
	"series_started_at" timestamp,
	"banner_closed_at" timestamp,
	"low_balance_since" timestamp,
	"stopped_at" timestamp,
	"stop_reason" varchar(16),
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
-- Append-only: the account's row with the highest id is in force.
CREATE TABLE IF NOT EXISTS "EmailConsent" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
	"user_id" uuid NOT NULL CONSTRAINT "EmailConsent_user_id_User_id_fk" REFERENCES "public"."User"("id") ON DELETE cascade,
	"is_granted" boolean NOT NULL,
	"email" varchar(255) NOT NULL,
	"source" varchar(24) NOT NULL,
	"text_version" varchar(32),
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "email_consent_text_version_check" CHECK (NOT "is_granted" OR "text_version" IS NOT NULL)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "email_consent_user_idx" ON "EmailConsent" USING btree ("user_id","id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "EmailSend" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL CONSTRAINT "EmailSend_user_id_User_id_fk" REFERENCES "public"."User"("id") ON DELETE cascade,
	"kind" varchar(24) NOT NULL,
	"dedupe_key" varchar(128) NOT NULL,
	"status" varchar(16) NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"resend_id" varchar(64),
	"error_code" varchar(64),
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	"sent_at" timestamp
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "email_send_dedupe_key_idx" ON "EmailSend" USING btree ("dedupe_key");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "email_send_user_kind_created_idx" ON "EmailSend" USING btree ("user_id","kind","created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "email_send_created_idx" ON "EmailSend" USING btree ("created_at");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "email_send_resend_id_idx" ON "EmailSend" USING btree ("resend_id") WHERE "EmailSend"."resend_id" IS NOT NULL;
--> statement-breakpoint
-- The accounts confirmed before the letters: a row with no series, so they get
-- no welcome letter. An account confirmed after this statement and before the
-- job first runs needs nothing here: the job makes its row, and while the flag
-- is off it makes it without a welcome.
INSERT INTO "EmailState" ("user_id")
SELECT "id" FROM "User"
WHERE "email_verified" = true AND "deleted_at" IS NULL
ON CONFLICT DO NOTHING;
