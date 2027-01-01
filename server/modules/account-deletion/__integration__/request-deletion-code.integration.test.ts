/**
 * Deletion codes against a real database: a letter that did not leave does not
 * count towards the attempt's five.
 */
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { db } from "@/server/db/connection";
import { type SignInAttempt, signInAttempt } from "@/server/db/schema";
import { dropUnsentDeletionCode } from "@/server/modules/account-deletion/queries/deletion-attempts";
import { requestDeletionCode } from "@/server/modules/account-deletion/request-deletion-code";
import {
  closeDatabaseConnection,
  resetMoneyTables,
  seedCurrency,
} from "@/tests/integration/helpers";

import { seedAccountWithEverything } from "./account-with-everything";

const FAILURES = 6;

const stubMail = (isFailing: boolean): void => {
  vi.spyOn(globalThis, "fetch").mockImplementation(() =>
    Promise.resolve(
      isFailing
        ? Response.json(
            { name: "application_error", message: "down" },
            { status: 500 }
          )
        : Response.json({ id: "letter" })
    )
  );
};

const readAttempt = async (userId: string): Promise<SignInAttempt> => {
  const [attempt] = await db
    .select()
    .from(signInAttempt)
    .where(eq(signInAttempt.userId, userId));

  return attempt;
};

/** As if the minute between letters had passed. */
const passCooldown = async (userId: string): Promise<void> => {
  await db
    .update(signInAttempt)
    .set({
      codeExpiresAt: sql`${signInAttempt.codeExpiresAt} - interval '61 seconds'`,
    })
    .where(eq(signInAttempt.userId, userId));
};

const seedAccount = async (): Promise<string> => {
  const { userId } = await seedAccountWithEverything({ password: null });
  await db.delete(signInAttempt).where(eq(signInAttempt.userId, userId));

  return userId;
};

const request = (userId: string) => requestDeletionCode({ userId, ip: null });

describe("requesting a deletion code", () => {
  beforeEach(async () => {
    await resetMoneyTables();
    await seedCurrency();
    vi.spyOn(console, "log").mockReturnValue(undefined);
    vi.spyOn(console, "warn").mockReturnValue(undefined);
    vi.spyOn(console, "error").mockReturnValue(undefined);
  });

  afterAll(async () => {
    await closeDatabaseConnection();
  });

  it("does not count a letter that did not leave, and keeps the minute", async () => {
    // Arrange
    const userId = await seedAccount();
    stubMail(true);

    // Act
    const first = await request(userId);
    const tooSoon = await request(userId);

    // Assert
    expect(first).toEqual({ status: "send_failed" });
    expect(tooSoon.status).toBe("wait");
    expect(await readAttempt(userId)).toMatchObject({
      codeHash: null,
      codesSent: 0,
    });
  });

  it("still sends five letters after more than five failures", async () => {
    // Arrange
    const userId = await seedAccount();
    stubMail(true);
    for (let index = 0; index < FAILURES; index += 1) {
      expect(await request(userId)).toEqual({ status: "send_failed" });
      await passCooldown(userId);
    }
    stubMail(false);

    // Act
    const statuses: string[] = [];
    for (let index = 0; index < FAILURES; index += 1) {
      statuses.push((await request(userId)).status);
      await passCooldown(userId);
    }

    // Assert
    expect(statuses).toEqual([
      ...new Array<string>(5).fill("sent"),
      "too_many_letters",
    ]);
    expect((await readAttempt(userId)).codesSent).toBe(5);
  });

  it("takes a late failure off the count and keeps the newer code", async () => {
    // Arrange: an earlier reservation fails after a later one went out.
    const userId = await seedAccount();
    stubMail(false);
    await request(userId);
    await passCooldown(userId);
    await request(userId);
    const before = await readAttempt(userId);

    // Act
    await dropUnsentDeletionCode(before.id, "hash-of-the-earlier-code");

    // Assert
    expect(await readAttempt(userId)).toMatchObject({
      codeHash: before.codeHash,
      codesSent: 1,
    });
  });

  it("never counts below zero", async () => {
    const userId = await seedAccount();
    stubMail(true);
    await request(userId);

    await dropUnsentDeletionCode((await readAttempt(userId)).id, "any-hash");

    expect((await readAttempt(userId)).codesSent).toBe(0);
  });
});
