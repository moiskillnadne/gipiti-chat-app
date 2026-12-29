-- First-party analytics: every page view and product event of the website, and
-- the anonymous browser id an account signed up from.
--
-- Additive: a new table and a nullable column. The column, its index and the
-- foreign key take a brief lock on "User"; the lock timeout makes a deploy
-- that cannot get it fail and retry (as 0055 to 0074 do).
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "signup_anonymous_id" uuid;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "user_signup_anonymous_id_idx" ON "User" USING btree ("signup_anonymous_id") WHERE "signup_anonymous_id" IS NOT NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "AnalyticsEvent" (
	"id" uuid PRIMARY KEY NOT NULL,
	"name" varchar(64) NOT NULL,
	"anonymous_id" uuid,
	"user_id" uuid CONSTRAINT "AnalyticsEvent_user_id_User_id_fk" REFERENCES "public"."User"("id") ON DELETE cascade,
	"session_id" uuid,
	"path" varchar(512),
	"props" jsonb NOT NULL,
	"context" jsonb NOT NULL,
	"created_at" timestamp NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "analytics_event_name_created_idx" ON "AnalyticsEvent" USING btree ("name","created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "analytics_event_anonymous_created_idx" ON "AnalyticsEvent" USING btree ("anonymous_id","created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "analytics_event_user_created_idx" ON "AnalyticsEvent" USING btree ("user_id","created_at") WHERE "user_id" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "analytics_event_created_idx" ON "AnalyticsEvent" USING btree ("created_at");
