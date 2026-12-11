-- Signals of a sign-up, kept on the account so the new-user bonuses (welcome,
-- email, quiz) can be withheld from a repeat sign-up. All columns are nullable:
-- an existing account has no reason and stays eligible.
--
-- The indexes are not unique: accounts that were already farmed would violate
-- a unique one. The lock timeout makes a deploy that cannot get the lock fail
-- and retry (as 0055 to 0061 do).
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "email_canonical" varchar(320);
--> statement-breakpoint
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "signup_ip_key" varchar(64);
--> statement-breakpoint
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "signup_device_id" uuid;
--> statement-breakpoint
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "signup_bonus_withheld_reason" varchar(16);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "user_email_canonical_idx" ON "User" ("email_canonical");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "user_signup_ip_key_created_idx" ON "User" ("signup_ip_key", "created_at") WHERE "signup_ip_key" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "user_signup_device_created_idx" ON "User" ("signup_device_id", "created_at") WHERE "signup_device_id" IS NOT NULL;
--> statement-breakpoint
-- Backfill. Mirrors `canonicalizeEmail` (server/modules/auth/canonical-email.ts):
-- trim and lower-case; split at the LAST "@"; drop the local part from its
-- first "+"; Gmail drops dots and becomes gmail.com; Yandex aliases turn dots
-- into "-" and become yandex.ru. A parity test runs this statement.
UPDATE "User" AS target
SET "email_canonical" = derived."canonical"
FROM (
  SELECT
    u."id" AS "id",
    CASE
      WHEN b."at_position" = 0 THEN a."lowered"
      WHEN b."domain" IN ('gmail.com', 'googlemail.com')
        THEN replace(b."local_part", '.', '') || '@gmail.com'
      WHEN b."domain" IN ('yandex.ru', 'ya.ru', 'yandex.com', 'yandex.by', 'yandex.kz', 'yandex.ua')
        THEN replace(b."local_part", '.', '-') || '@yandex.ru'
      ELSE b."local_part" || '@' || b."domain"
    END AS "canonical"
  FROM "User" AS u
  CROSS JOIN LATERAL (SELECT lower(btrim(u."email")) AS "lowered") AS a
  CROSS JOIN LATERAL (
    SELECT
      CASE
        WHEN position('@' IN a."lowered") = 0 THEN 0
        ELSE length(a."lowered") - position('@' IN reverse(a."lowered")) + 1
      END AS "at_position"
  ) AS at_pos
  CROSS JOIN LATERAL (
    SELECT
      at_pos."at_position" AS "at_position",
      split_part(left(a."lowered", greatest(at_pos."at_position" - 1, 0)), '+', 1) AS "local_part",
      substr(a."lowered", at_pos."at_position" + 1) AS "domain"
  ) AS b
  WHERE u."email_canonical" IS NULL
) AS derived
WHERE target."id" = derived."id";
