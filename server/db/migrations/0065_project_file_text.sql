-- The text of a project file, so the model can read it.
--
-- "ProjectFileText" holds what was extracted from one "ProjectFile" (at most
-- 300 000 characters) and goes with it. It is a table of its own so that file
-- lists never load the text. Files from before have no row and are read at the
-- next turn of a chat of their project.
--
-- Additive: a new table, so nothing is rewritten. The foreign key takes a brief
-- lock on "ProjectFile"; the lock timeout makes a deploy that cannot get it
-- fail and retry (as 0055 to 0064 do).
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "ProjectFileText" (
	"file_id" uuid PRIMARY KEY NOT NULL CONSTRAINT "ProjectFileText_file_id_ProjectFile_id_fk" REFERENCES "public"."ProjectFile"("id") ON DELETE cascade,
	"status" varchar(16) NOT NULL,
	"text" text,
	"char_count" integer DEFAULT 0 NOT NULL,
	"is_truncated" boolean DEFAULT false NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"extracted_at" timestamp DEFAULT now() NOT NULL
);
