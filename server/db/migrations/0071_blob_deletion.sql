CREATE TABLE IF NOT EXISTS "BlobDeletion" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"url" text NOT NULL,
	"is_project_file" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"not_before" timestamp NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_error" varchar(64)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "blob_deletion_user_url_idx" ON "BlobDeletion" USING btree ("user_id","url");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "blob_deletion_not_before_idx" ON "BlobDeletion" USING btree ("not_before");
