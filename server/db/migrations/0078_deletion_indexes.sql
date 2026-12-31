-- Indexes for deleting chats and accounts. A foreign key is checked once for
-- every deleted row, and without an index each check of these four columns
-- reads its whole table.
--
-- Indexes only, so the previous deployment is not affected. A plain
-- CREATE INDEX blocks writes to its table until the migration commits (the
-- migrator runs in a transaction, so CONCURRENTLY is not possible); the lock
-- timeout makes a deploy that cannot get a lock fail and retry.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "transaction_chat_id_idx" ON "Transaction" USING btree ("chat_id") WHERE "Transaction"."chat_id" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "transaction_message_id_idx" ON "Transaction" USING btree ("message_id") WHERE "Transaction"."message_id" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "vote_v2_message_id_idx" ON "Vote_v2" USING btree ("messageId");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "stream_chat_id_idx" ON "Stream" USING btree ("chatId");
