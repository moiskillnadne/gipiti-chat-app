-- Per-key option "errors as answer": for a key with it on, the public API
-- answers an access or money refusal as a normal 200 model answer whose text is
-- the reason, because chat clients such as Dictator do not show `error.message`.
--
-- Additive: a constant default on a NOT NULL column is a metadata-only
-- change in PostgreSQL 11+, so it takes no table rewrite. The lock timeout makes
-- a deploy that cannot get the lock fail and retry (as 0055 to 0060 do).
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
ALTER TABLE "ApiKey" ADD COLUMN IF NOT EXISTS "answer_errors_as_text" boolean DEFAULT false NOT NULL;
