-- Integrations: the services users write that they miss.
--
-- Additive: a new table only. The foreign key takes a brief lock on "User";
-- the lock timeout makes a deploy that cannot get it fail and retry (as 0055
-- to 0068 do).
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "IntegrationRequest" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL CONSTRAINT "IntegrationRequest_user_id_User_id_fk" REFERENCES "public"."User"("id") ON DELETE cascade,
	"service_name" varchar(120) NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "integration_request_user_service_idx" ON "IntegrationRequest" ("user_id",lower("service_name"));
