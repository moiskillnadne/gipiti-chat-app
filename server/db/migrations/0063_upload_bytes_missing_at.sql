-- When the first `complete` of an upload found no blob: the client is done
-- sending, so the upload no longer counts toward the cap on uploads waiting for
-- their bytes. Nullable, so adding it rewrites nothing. The lock timeout makes
-- a deploy that cannot get the lock fail and retry (as 0055 to 0062 do).
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
ALTER TABLE "Upload" ADD COLUMN IF NOT EXISTS "bytes_missing_at" timestamp;
