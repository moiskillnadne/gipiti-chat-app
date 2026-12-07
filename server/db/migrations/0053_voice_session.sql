-- Live voice dictation budget (voice input in the composer).
--
-- One row per started dictation: how many seconds were reserved from the
-- user's daily allowance when it started, and how many were actually used
-- once the client reported the end (null until then). The daily sum and the
-- per-day session count are read from here.
--
-- Additive: a new table and an index on it.
CREATE TABLE IF NOT EXISTS "VoiceSession" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"model" varchar(128) NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"reserved_seconds" integer NOT NULL,
	"used_seconds" integer,
	"finished_at" timestamp
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "VoiceSession" ADD CONSTRAINT "VoiceSession_user_id_User_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."User"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "voice_session_user_id_created_at_idx" ON "VoiceSession" USING btree ("user_id","created_at");
