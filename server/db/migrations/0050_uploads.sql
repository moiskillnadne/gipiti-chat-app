-- Direct-to-store uploads (roadmap Phase 5b, GIPITI-266).
--
-- A client asks for an upload ("Upload" row, status pending), sends the bytes
-- to the Blob store with a token signed for one pathname, type and size, and
-- then calls complete, which looks at the stored blob and marks the row ready
-- or rejected. A project file is made from a ready upload, so
-- "ProjectFile"."upload_id" says which one (unique: an upload becomes at most
-- one file). Files made by the legacy route have no upload.
--
-- Additive: a new table, a nullable column and indexes on them.
CREATE TABLE IF NOT EXISTS "Upload" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"purpose" varchar(32) NOT NULL,
	"status" varchar(16) DEFAULT 'pending' NOT NULL,
	"pathname" varchar(1024) NOT NULL,
	"filename" varchar(255) NOT NULL,
	"declared_media_type" varchar(128) NOT NULL,
	"declared_size_bytes" integer NOT NULL,
	"max_size_bytes" integer NOT NULL,
	"expires_at" timestamp NOT NULL,
	"url" text,
	"name" varchar(256),
	"media_type" varchar(128),
	"size_bytes" integer,
	"is_truncated" boolean DEFAULT false NOT NULL,
	"rejection_reason" varchar(32),
	"attached_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ProjectFile" ADD COLUMN IF NOT EXISTS "upload_id" uuid;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "Upload" ADD CONSTRAINT "Upload_user_id_User_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."User"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "ProjectFile" ADD CONSTRAINT "ProjectFile_upload_id_Upload_id_fk" FOREIGN KEY ("upload_id") REFERENCES "public"."Upload"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "upload_pathname_idx" ON "Upload" USING btree ("pathname");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "upload_user_id_idx" ON "Upload" USING btree ("user_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "upload_status_created_at_idx" ON "Upload" USING btree ("status","created_at");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "project_file_upload_id_idx" ON "ProjectFile" USING btree ("upload_id");
