-- Integrations: services a user connects over MCP (Gmail, Google Calendar,
-- Linear), the consent screens in progress and the changes that wait for the
-- user's approval.
--
-- Additive: new tables only. The foreign keys take brief locks on "User" and
-- "Chat"; the lock timeout makes a deploy that cannot get them fail and retry
-- (as 0055 to 0067 do).
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "IntegrationConnection" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL CONSTRAINT "IntegrationConnection_user_id_User_id_fk" REFERENCES "public"."User"("id") ON DELETE cascade,
	"provider" varchar(32) NOT NULL,
	"status" varchar(16) DEFAULT 'active' NOT NULL,
	"account_label" varchar(320),
	"sealed_credentials" text NOT NULL,
	"access_token_expires_at" timestamp,
	"token_version" integer DEFAULT 0 NOT NULL,
	"refresh_lease_until" timestamp,
	"tools" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"tools_read_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "integration_connection_user_provider_idx" ON "IntegrationConnection" ("user_id","provider");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "IntegrationOAuthState" (
	"state_hash" varchar(64) PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL CONSTRAINT "IntegrationOAuthState_user_id_User_id_fk" REFERENCES "public"."User"("id") ON DELETE cascade,
	"provider" varchar(32) NOT NULL,
	"sealed_payload" text NOT NULL,
	"expires_at" timestamp NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "integration_oauth_state_user_idx" ON "IntegrationOAuthState" ("user_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "IntegrationAction" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL CONSTRAINT "IntegrationAction_user_id_User_id_fk" REFERENCES "public"."User"("id") ON DELETE cascade,
	"chat_id" uuid NOT NULL CONSTRAINT "IntegrationAction_chat_id_Chat_id_fk" REFERENCES "public"."Chat"("id") ON DELETE cascade,
	"connection_id" uuid CONSTRAINT "IntegrationAction_connection_id_IntegrationConnection_id_fk" REFERENCES "public"."IntegrationConnection"("id") ON DELETE set null,
	"provider" varchar(32) NOT NULL,
	"tool_name" varchar(128) NOT NULL,
	"tool_arguments" jsonb NOT NULL,
	"status" varchar(16) DEFAULT 'pending' NOT NULL,
	"result_summary" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"expires_at" timestamp NOT NULL,
	"decided_at" timestamp
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "integration_action_user_idx" ON "IntegrationAction" ("user_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "integration_action_chat_idx" ON "IntegrationAction" ("chat_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "integration_action_connection_idx" ON "IntegrationAction" ("connection_id");
