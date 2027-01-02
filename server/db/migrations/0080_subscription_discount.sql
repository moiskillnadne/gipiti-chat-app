-- The one-time discount offered to a user who cancels a subscription: the next
-- charges of that subscription at a lower price.
--
-- Additive: one new table only, so the previous deployment is not affected.
-- The foreign keys take a brief lock on "User" and "UserSubscription"; the lock
-- timeout makes a deploy that cannot get it fail and retry (as 0076 does).
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "SubscriptionDiscount" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL CONSTRAINT "SubscriptionDiscount_user_id_User_id_fk" REFERENCES "public"."User"("id") ON DELETE cascade,
	"user_subscription_id" uuid NOT NULL CONSTRAINT "subscription_discount_user_subscription_id_fk" REFERENCES "public"."UserSubscription"("id") ON DELETE cascade,
	"discounted_price_minor" bigint NOT NULL CONSTRAINT "subscription_discount_price_check" CHECK ("discounted_price_minor" > 0),
	"total_charges" integer NOT NULL CONSTRAINT "subscription_discount_total_charges_check" CHECK ("total_charges" > 0),
	"used_charges" integer DEFAULT 0 NOT NULL,
	"status" varchar(16) NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "subscription_discount_used_charges_check" CHECK ("used_charges" BETWEEN 0 AND "total_charges")
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "subscription_discount_user_idx" ON "SubscriptionDiscount" USING btree ("user_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "subscription_discount_user_subscription_idx" ON "SubscriptionDiscount" USING btree ("user_subscription_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "subscription_discount_unfinished_idx" ON "SubscriptionDiscount" USING btree ("status","updated_at") WHERE "SubscriptionDiscount"."status" <> 'finished';
