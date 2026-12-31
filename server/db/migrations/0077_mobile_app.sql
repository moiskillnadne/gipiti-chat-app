-- What the mobile app needs: the mark of a deleted account, the app's part of a
-- sign-in with Yandex ID or VK ID, and reports on model answers.
--
-- Additive: nullable columns and one new table, so the previous deployment is
-- not affected. "User" and "SignInAttempt" are locked briefly; the lock timeout
-- makes a deploy that cannot get a lock fail and retry (as 0055 to 0076 do).
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "deleted_at" timestamp;
--> statement-breakpoint
ALTER TABLE "SignInAttempt" ADD COLUMN IF NOT EXISTS "app_redirect" text;
--> statement-breakpoint
ALTER TABLE "SignInAttempt" ADD COLUMN IF NOT EXISTS "app_challenge" varchar(128);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "MessageReport" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL CONSTRAINT "MessageReport_user_id_User_id_fk" REFERENCES "public"."User"("id") ON DELETE cascade,
	-- No foreign keys on purpose: a report outlives a deleted chat and never
	-- blocks the deletion.
	"chat_id" uuid NOT NULL,
	"message_id" uuid NOT NULL,
	"model_id" varchar(128),
	"reason" varchar(32) NOT NULL,
	"comment" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "message_report_user_message_idx" ON "MessageReport" USING btree ("user_id","message_id");
