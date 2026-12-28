-- The referral program: every account gets a referral code, and one row per
-- invited account records who invited it and what was paid.
--
-- The column default is volatile, so each existing row gets its own value, and
-- the previous deployment keeps inserting accounts without naming the column.
-- Adding it rewrites "User" under an exclusive lock, and the foreign keys take
-- a brief lock on it too; the lock timeout makes a deploy that cannot get them
-- fail and retry (as 0055 to 0072 do).
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "referral_code" varchar(10) DEFAULT substr(replace(gen_random_uuid()::text, '-', ''), 1, 10) NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "user_referral_code_unique_idx" ON "User" USING btree ("referral_code");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "Referral" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"friend_user_id" uuid NOT NULL CONSTRAINT "Referral_friend_user_id_User_id_fk" REFERENCES "public"."User"("id") ON DELETE cascade,
	"referrer_user_id" uuid CONSTRAINT "Referral_referrer_user_id_User_id_fk" REFERENCES "public"."User"("id") ON DELETE set null,
	"blocked_reason" varchar(16),
	"payment_intent_id" uuid,
	"payment_amount_minor" bigint,
	"paid_at" timestamp,
	"friend_bonus_minor" bigint,
	"referrer_bonus_minor" bigint,
	"referrer_due_at" timestamp,
	"referrer_settled_at" timestamp,
	"referrer_outcome" varchar(16),
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "referral_friend_user_id_idx" ON "Referral" USING btree ("friend_user_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "referral_referrer_created_idx" ON "Referral" USING btree ("referrer_user_id","created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "referral_referrer_due_idx" ON "Referral" USING btree ("referrer_due_at") WHERE "referrer_settled_at" IS NULL;
