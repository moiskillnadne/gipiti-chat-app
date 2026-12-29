-- Sign-in with Yandex ID and VK ID: the service accounts linked to a user, and
-- the trips to a service that are still in progress.
--
-- Additive: two new tables only, so the previous deployment is not affected.
-- The foreign keys take a brief lock on "User"; the lock timeout makes a deploy
-- that cannot get it fail and retry (as 0055 to 0075 do).
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "UserIdentity" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL CONSTRAINT "UserIdentity_user_id_User_id_fk" REFERENCES "public"."User"("id") ON DELETE cascade,
	"provider" varchar(16) NOT NULL,
	"provider_user_id" varchar(128) NOT NULL,
	"email" varchar(320),
	"created_at" timestamp DEFAULT now() NOT NULL,
	"last_used_at" timestamp
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "user_identity_provider_account_idx" ON "UserIdentity" USING btree ("provider","provider_user_id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "user_identity_user_provider_idx" ON "UserIdentity" USING btree ("user_id","provider");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "SignInAttempt" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"purpose" varchar(16) NOT NULL,
	"provider" varchar(16),
	"state_hash" varchar(64),
	"browser_hash" varchar(64),
	"sealed_verifier" text,
	"return_to" varchar(2048),
	"user_id" uuid CONSTRAINT "SignInAttempt_user_id_User_id_fk" REFERENCES "public"."User"("id") ON DELETE cascade,
	"account_token_version" integer,
	"state_used_at" timestamp,
	"provider_user_id" varchar(128),
	"provider_email" varchar(320),
	"email" varchar(320),
	"code_hash" varchar(64),
	"code_expires_at" timestamp,
	"code_attempts" integer DEFAULT 0 NOT NULL,
	"codes_sent" integer DEFAULT 0 NOT NULL,
	"code_verified_at" timestamp,
	"ticket_hash" varchar(64),
	"ticket_expires_at" timestamp,
	"ticket_used_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"expires_at" timestamp NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "sign_in_attempt_state_hash_idx" ON "SignInAttempt" USING btree ("state_hash");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "sign_in_attempt_browser_hash_idx" ON "SignInAttempt" USING btree ("browser_hash");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "sign_in_attempt_ticket_hash_idx" ON "SignInAttempt" USING btree ("ticket_hash");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sign_in_attempt_user_idx" ON "SignInAttempt" USING btree ("user_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sign_in_attempt_expires_at_idx" ON "SignInAttempt" USING btree ("expires_at");
