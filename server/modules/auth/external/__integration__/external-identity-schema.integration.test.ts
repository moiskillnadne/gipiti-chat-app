/**
 * The tables of sign-in with outside services: their unique indexes, the
 * cascade from `User`, the clean-up of expired attempts and a second run of
 * the migration.
 */
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { GET } from "@/app/api/cron/cleanup-payment-intents/route";
import { db } from "@/server/db/connection";
import { signInAttempt, user, userIdentity } from "@/server/db/schema";
import { isUniqueViolation } from "@/server/db/unique-violation";
import { deleteExpiredSignInAttempts } from "@/server/modules/auth/external/queries/delete-expired-sign-in-attempts";
import {
  closeDatabaseConnection,
  resetMoneyTables,
  seedCurrency,
  seedUserWithBalance,
} from "@/tests/integration/helpers";

const CRON_SECRET = "integration-cron-secret";
const ONE_MINUTE_MS = 60_000;

type AttemptSeed = Partial<typeof signInAttempt.$inferInsert>;

const seedAttempt = async (seed: AttemptSeed = {}): Promise<string> => {
  const [created] = await db
    .insert(signInAttempt)
    .values({
      purpose: "sign_in",
      expiresAt: new Date(Date.now() + ONE_MINUTE_MS),
      ...seed,
    })
    .returning({ id: signInAttempt.id });

  return created.id;
};

const readAttemptIds = async (): Promise<string[]> => {
  const rows = await db.select({ id: signInAttempt.id }).from(signInAttempt);

  return rows.map((row) => row.id);
};

const readDatabaseError = async (work: Promise<unknown>): Promise<unknown> => {
  try {
    await work;
  } catch (error) {
    return error;
  }

  return null;
};

describe("external sign-in tables against a real database", () => {
  beforeEach(async () => {
    vi.spyOn(console, "log").mockReturnValue(undefined);
    await resetMoneyTables();
    // Attempts without a user are not reached by the cascade of the reset.
    await db.delete(signInAttempt);
    await seedCurrency();
  });

  afterAll(async () => {
    await closeDatabaseConnection();
  });

  it("links a service account to one user only", async () => {
    // Arrange
    const firstUserId = await seedUserWithBalance();
    const secondUserId = await seedUserWithBalance();
    const account = { provider: "yandex" as const, providerUserId: "42" };
    await db.insert(userIdentity).values({ userId: firstUserId, ...account });

    // Act
    const error = await readDatabaseError(
      db.insert(userIdentity).values({ userId: secondUserId, ...account })
    );

    // Assert
    expect(isUniqueViolation(error)).toBe(true);
  });

  it("links one account of a service to a user", async () => {
    // Arrange
    const userId = await seedUserWithBalance();
    await db
      .insert(userIdentity)
      .values({ userId, provider: "vk", providerUserId: "1" });

    // Act
    const error = await readDatabaseError(
      db
        .insert(userIdentity)
        .values({ userId, provider: "vk", providerUserId: "2" })
    );

    // Assert
    expect(isUniqueViolation(error)).toBe(true);
  });

  it.each(["stateHash", "browserHash", "ticketHash"] as const)(
    "refuses a repeated %s and allows many rows without one",
    async (column) => {
      // Arrange
      const hash = randomUUID().replaceAll("-", "");
      await seedAttempt();
      await seedAttempt();
      await seedAttempt({ [column]: hash });

      // Act
      const error = await readDatabaseError(seedAttempt({ [column]: hash }));

      // Assert
      expect(isUniqueViolation(error)).toBe(true);
      expect(await readAttemptIds()).toHaveLength(3);
    }
  );

  it("removes identities and attempts with their user", async () => {
    // Arrange
    const userId = await seedUserWithBalance();
    await db
      .insert(userIdentity)
      .values({ userId, provider: "yandex", providerUserId: "42" });
    await seedAttempt({ purpose: "link", userId });
    const anonymousAttemptId = await seedAttempt();

    // Act
    await db.delete(user).where(eq(user.id, userId));

    // Assert
    expect(await db.select().from(userIdentity)).toEqual([]);
    expect(await readAttemptIds()).toEqual([anonymousAttemptId]);
  });

  it("deletes the attempts that expired by now and keeps the rest", async () => {
    // Arrange
    const now = new Date();
    await seedAttempt({ expiresAt: new Date(now.getTime() - ONE_MINUTE_MS) });
    await seedAttempt({ expiresAt: now });
    const liveAttemptId = await seedAttempt({
      expiresAt: new Date(now.getTime() + ONE_MINUTE_MS),
    });

    // Act
    const deleted = await deleteExpiredSignInAttempts(now);

    // Assert
    expect(deleted).toBe(2);
    expect(await readAttemptIds()).toEqual([liveAttemptId]);
  });

  it("is cleaned by the housekeeping cron", async () => {
    // Arrange
    vi.stubEnv("CRON_SECRET", CRON_SECRET);
    await seedAttempt({ expiresAt: new Date(Date.now() - ONE_MINUTE_MS) });

    // Act
    const response = await GET(
      new Request("http://localhost/api/cron/cleanup-payment-intents", {
        headers: { authorization: `Bearer ${CRON_SECRET}` },
      })
    );

    // Assert
    expect(await response.json()).toMatchObject({ deletedSignInAttempts: 1 });
    expect(await readAttemptIds()).toEqual([]);
  });

  it("has a migration that can run a second time", async () => {
    // Arrange
    const migration = await readFile(
      resolve("server/db/migrations/0076_external_identity.sql"),
      "utf8"
    );
    const statements = migration.split("--> statement-breakpoint");

    // Act
    const secondRun = db.transaction(async (transaction) => {
      for (const statement of statements) {
        await transaction.execute(sql.raw(statement));
      }
    });

    // Assert
    await expect(secondRun).resolves.toBeUndefined();
  });
});
