-- Memory: facts GIPITI remembers from chats, and what is left to read.
--
-- "Memory" is one row per account ("project_id" null) and one per project,
-- made on first need. "MemoryFact" holds the facts. "ChatMemoryState" says,
-- per chat and memory, how far the chat was read and when it is due.
--
-- Additive: new tables only. The foreign keys take brief locks on "User",
-- "Project" and "Chat"; the lock timeout makes a deploy that cannot get them
-- fail and retry (as 0055 to 0065 do).
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "Memory" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL CONSTRAINT "Memory_user_id_User_id_fk" REFERENCES "public"."User"("id") ON DELETE cascade,
	"project_id" uuid CONSTRAINT "Memory_project_id_Project_id_fk" REFERENCES "public"."Project"("id") ON DELETE cascade,
	"is_enabled" boolean DEFAULT true NOT NULL,
	"read_from" timestamp,
	"edited_at" timestamp,
	"lease_token" uuid,
	"lease_until" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "memory_account_idx" ON "Memory" ("user_id") WHERE "project_id" IS NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "memory_project_idx" ON "Memory" ("project_id") WHERE "project_id" IS NOT NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "MemoryFact" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"memory_id" uuid NOT NULL CONSTRAINT "MemoryFact_memory_id_Memory_id_fk" REFERENCES "public"."Memory"("id") ON DELETE cascade,
	"text" varchar(240) NOT NULL,
	"kind" varchar(16) NOT NULL,
	"origin" varchar(8) NOT NULL,
	"source_chat_id" uuid CONSTRAINT "MemoryFact_source_chat_id_Chat_id_fk" REFERENCES "public"."Chat"("id") ON DELETE set null,
	"source_message_id" uuid,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "memory_fact_memory_created_idx" ON "MemoryFact" ("memory_id","created_at","id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "memory_fact_source_chat_idx" ON "MemoryFact" ("source_chat_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "ChatMemoryState" (
	"chat_id" uuid NOT NULL CONSTRAINT "ChatMemoryState_chat_id_Chat_id_fk" REFERENCES "public"."Chat"("id") ON DELETE cascade,
	"memory_id" uuid NOT NULL CONSTRAINT "ChatMemoryState_memory_id_Memory_id_fk" REFERENCES "public"."Memory"("id") ON DELETE cascade,
	"read_from" timestamp,
	"processed_through" timestamp,
	"due_at" timestamp,
	"attempts" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "ChatMemoryState_chat_id_memory_id_pk" PRIMARY KEY("chat_id","memory_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "chat_memory_state_memory_idx" ON "ChatMemoryState" ("memory_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "chat_memory_state_due_idx" ON "ChatMemoryState" ("due_at") WHERE "due_at" IS NOT NULL;
