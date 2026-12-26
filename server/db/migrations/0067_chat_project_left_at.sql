-- When a chat last left a project.
--
-- What was written inside a project must not reach the account memory, so the
-- memory reads a chat only from this moment on. A trigger writes it, because a
-- chat leaves a project in several ways: a move, and the deletion of the
-- project (`ON DELETE SET NULL`, which no application code sees per chat).
--
-- Additive: a nullable column and a trigger; nothing is rewritten. Both lock
-- "Chat" briefly; the lock timeout makes a deploy that cannot get the lock
-- fail and retry (as 0055 to 0066 do).
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
ALTER TABLE "Chat" ADD COLUMN IF NOT EXISTS "project_left_at" timestamp;
--> statement-breakpoint
-- `clock_timestamp`, not `now`: a move may wait for the chat's lock, and what
-- was written meanwhile belongs to the project.
CREATE OR REPLACE FUNCTION "chat_mark_project_left"() RETURNS trigger AS $$
BEGIN
	-- The app writes message times, so its clock may run ahead of this one:
	-- never earlier than the chat's last message. GREATEST ignores a null.
	NEW."project_left_at" := GREATEST(
		clock_timestamp() AT TIME ZONE 'UTC',
		OLD."last_message_at" + interval '1 millisecond'
	);
	RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "chat_project_left" ON "Chat";
--> statement-breakpoint
CREATE TRIGGER "chat_project_left" BEFORE UPDATE OF "project_id" ON "Chat"
	FOR EACH ROW
	WHEN (OLD."project_id" IS NOT NULL AND OLD."project_id" IS DISTINCT FROM NEW."project_id")
	EXECUTE FUNCTION "chat_mark_project_left"();
