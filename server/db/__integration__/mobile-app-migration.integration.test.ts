import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { db } from "@/server/db/connection";
import { chat, messageReport, user } from "@/server/db/schema";
import { isUniqueViolation } from "@/server/db/unique-violation";
import {
  closeDatabaseConnection,
  resetMoneyTables,
} from "@/tests/integration/helpers";

const MIGRATION_PATH = join(
  process.cwd(),
  "server/db/migrations/0077_mobile_app.sql"
);
const STATEMENT_BREAKPOINT = "--> statement-breakpoint";

const seedUserId = async (): Promise<string> => {
  const [created] = await db
    .insert(user)
    .values({ email: `${randomUUID()}@example.com` })
    .returning({ id: user.id });

  return created.id;
};

describe("migration 0077 for the mobile app", () => {
  beforeEach(async () => {
    await resetMoneyTables();
  });

  afterAll(async () => {
    await closeDatabaseConnection();
  });

  it("does no harm when it runs again on a migrated database", async () => {
    const statements = readFileSync(MIGRATION_PATH, "utf8").split(
      STATEMENT_BREAKPOINT
    );

    const rerun = db.transaction(async (tx) => {
      for (const statement of statements) {
        await tx.execute(sql.raw(statement));
      }
    });

    await expect(rerun).resolves.toBeUndefined();
  });

  it("keeps a report when its chat is deleted and drops it with its user", async () => {
    // Arrange
    const userId = await seedUserId();
    const chatId = randomUUID();
    await db.insert(chat).values({
      id: chatId,
      userId,
      title: "Reported",
      createdAt: new Date(),
    });
    await db.insert(messageReport).values({
      userId,
      chatId,
      messageId: randomUUID(),
      reason: "other",
    });

    // Act
    await db.delete(chat).where(eq(chat.id, chatId));
    const afterChat = await db.select().from(messageReport);
    await db.delete(user).where(eq(user.id, userId));
    const afterUser = await db.select().from(messageReport);

    // Assert
    expect(afterChat).toHaveLength(1);
    expect(afterUser).toHaveLength(0);
  });

  it("holds one report per user and message", async () => {
    // Arrange
    const report = {
      userId: await seedUserId(),
      chatId: randomUUID(),
      messageId: randomUUID(),
      reason: "other",
    };
    await db.insert(messageReport).values(report);

    // Act
    const failure = await db
      .insert(messageReport)
      .values(report)
      .then(
        () => null,
        (error: unknown) => error
      );

    // Assert
    expect(isUniqueViolation(failure)).toBe(true);
  });
});
