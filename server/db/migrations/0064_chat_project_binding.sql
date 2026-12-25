-- A chat can belong to a project.
--
-- "Chat"."project_id" is the project a chat was created in; deleting the
-- project keeps the chat and clears it. "Chat"."last_message_at" is written only
-- for chats of a project, to list them by last activity: it is not backfilled,
-- so the largest tables are not walked. "Project"."archived_at" marks an
-- archived project.
--
-- Additive: nullable columns, so nothing is rewritten, and a new all-NULL column
-- makes Postgres skip validating the foreign key. The partial index serves the
-- chats of a project (and the ON DELETE SET NULL) and holds no row for the
-- other chats. The lock timeout makes a deploy that cannot get the lock fail and
-- retry (as 0055 to 0063 do).
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
ALTER TABLE "Project" ADD COLUMN IF NOT EXISTS "archived_at" timestamp;
--> statement-breakpoint
ALTER TABLE "Chat" ADD COLUMN IF NOT EXISTS "project_id" uuid CONSTRAINT "Chat_project_id_Project_id_fk" REFERENCES "public"."Project"("id") ON DELETE set null;
--> statement-breakpoint
ALTER TABLE "Chat" ADD COLUMN IF NOT EXISTS "last_message_at" timestamp;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "chat_project_last_message_idx" ON "Chat" USING btree ("project_id","last_message_at" DESC,"id" DESC) WHERE "Chat"."project_id" IS NOT NULL;
