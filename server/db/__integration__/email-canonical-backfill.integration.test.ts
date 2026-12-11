import { readFileSync } from "node:fs";
import { join } from "node:path";

import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { db } from "@/server/db/connection";
import { user } from "@/server/db/schema";
import { canonicalizeEmail } from "@/server/modules/auth/canonical-email";
import {
  closeDatabaseConnection,
  resetMoneyTables,
} from "@/tests/integration/helpers";

const MIGRATION_PATH = join(
  process.cwd(),
  "server/db/migrations/0062_user_signup_bonus_signals.sql"
);
const STATEMENT_BREAKPOINT = "--> statement-breakpoint";

/** The migration's backfill, exactly as it is shipped. */
const readBackfillStatement = (): string => {
  const statement = readFileSync(MIGRATION_PATH, "utf8")
    .split(STATEMENT_BREAKPOINT)
    .find((part) => part.includes('UPDATE "User"'));

  if (statement === undefined) {
    throw new Error("The backfill UPDATE is missing from migration 0062");
  }

  return statement;
};

const SAMPLES = [
  "john@gmail.com",
  "J.o.hn@gmail.com",
  "j.o.hn+shop@gmail.com",
  "john@googlemail.com",
  "jo.hn@GoogleMail.com",
  "John.Doe+tag@Gmail.com",
  "john.doe@yandex.ru",
  "john.doe@ya.ru",
  "john.doe+x@yandex.com",
  "john.doe@yandex.by",
  "john.doe@yandex.kz",
  "john.doe@yandex.ua",
  "john.doe@mail.ru",
  "john.doe+tag@mail.ru",
  "+tag@example.com",
  "a@b@gmail.com",
  "a.b@c.d@yandex.ru",
  "plain.local@example.com",
];

describe("the email_canonical backfill of migration 0062", () => {
  beforeEach(async () => {
    await resetMoneyTables();
  });

  afterAll(async () => {
    await closeDatabaseConnection();
  });

  it("gives every sample the value canonicalizeEmail gives it", async () => {
    // Arrange: rows as they were before the column existed
    await db.insert(user).values(SAMPLES.map((email) => ({ email })));
    await db.update(user).set({ emailCanonical: null });

    // Act
    await db.execute(sql.raw(readBackfillStatement()));

    // Assert
    const rows = await db
      .select({ email: user.email, emailCanonical: user.emailCanonical })
      .from(user)
      .where(eq(user.emailVerified, false));
    expect(rows).toHaveLength(SAMPLES.length);
    for (const row of rows) {
      expect(row.emailCanonical, row.email).toBe(canonicalizeEmail(row.email));
    }
  });
});
