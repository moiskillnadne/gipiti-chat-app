/**
 * Deleting an account against a real database: what is gone, what stays, and
 * that nothing changes when the deletion is refused.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { db } from "@/server/db/connection";
import { blobDeletion } from "@/server/db/schema";
import { finishDeletion } from "@/server/modules/account-deletion/after-deletion";
import { deleteAccount } from "@/server/modules/account-deletion/delete-account";
import { TABLE_FATES } from "@/server/modules/account-deletion/table-inventory";
import { TEST_BLOB_TOKEN } from "@/server/modules/uploads/__integration__/fake-blob-store";
import { createUser } from "@/server/modules/users/queries/create-user";
import { getUserByEmail } from "@/server/modules/users/queries/get-by-email";
import {
  closeDatabaseConnection,
  readBalance,
  readTransactions,
  readUserSubscriptions,
  resetMoneyTables,
  seedCurrency,
} from "@/tests/integration/helpers";

import {
  countRows,
  PASSWORD,
  readUser,
  seedAccountWithEverything,
} from "./account-with-everything";
import { stubServices } from "./stub-services";

/** 5.00 in the subscription pool and a debt of 2.00 in the top-up one. */
const REMAINDER = 300;

const remove = (
  userId: string,
  password = PASSWORD,
  expectedForfeitMinor: number | undefined = REMAINDER
) =>
  deleteAccount({
    userId,
    proof: { password },
    expectedForfeitMinor,
    ip: null,
  });

const namesWithFate = (fate: string): string[] =>
  Object.entries(TABLE_FATES)
    .filter(([, entry]) => entry.fate === fate)
    .map(([name]) => name);

describe("deleting an account", () => {
  beforeEach(async () => {
    await resetMoneyTables();
    await db.delete(blobDeletion);
    await seedCurrency();
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", TEST_BLOB_TOKEN);
    vi.spyOn(console, "log").mockReturnValue(undefined);
    vi.spyOn(console, "info").mockReturnValue(undefined);
    vi.spyOn(console, "warn").mockReturnValue(undefined);
    vi.spyOn(console, "error").mockReturnValue(undefined);
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    await closeDatabaseConnection();
  });

  it("empties what is the account's, keeps the money records, touches nobody else", async () => {
    // Arrange
    const account = await seedAccountWithEverything();
    const other = await seedAccountWithEverything();
    const otherBefore = await countRows(other.userId);
    const before = await countRows(account.userId);
    const { cancelled } = stubServices();

    // Act
    const result = await remove(account.userId);

    // Assert
    expect(result).toEqual({ kind: "deleted", email: account.email });
    expect(cancelled).toEqual([account.externalSubscriptionId]);
    const after = await countRows(account.userId);
    for (const table of namesWithFate("deleted")) {
      // Every table was seeded, so an empty one was really emptied.
      expect({ table, seeded: before[table] > 0 }).toEqual({
        table,
        seeded: true,
      });
      expect({ table, rows: after[table] }).toEqual({ table, rows: 0 });
    }
    expect(after).toMatchObject({
      Balance: 1,
      Transaction: 2,
      PaymentIntent: 2,
      UserSubscription: 1,
    });
    expect(await countRows(other.userId)).toEqual(otherBefore);
  });

  it("forfeits both pools, a debt included, and closes the subscription", async () => {
    // Arrange
    const { userId } = await seedAccountWithEverything();
    stubServices();

    // Act
    await remove(userId);

    // Assert
    expect(await readBalance(userId)).toMatchObject({
      subscriptionAmount: 0,
      topupAmount: 0,
    });
    expect(await readTransactions(userId)).toEqual(
      expect.arrayContaining(
        [
          { pool: "subscription", amount: -500 },
          { pool: "topup", amount: 200 },
        ].map((row) =>
          expect.objectContaining({
            ...row,
            type: "adjustment",
            referenceType: "account_deletion",
          })
        )
      )
    );
    expect(await readUserSubscriptions(userId)).toMatchObject([
      { status: "cancelled", cancelAtPeriodEnd: true, cardToken: null },
    ]);
  });

  it("strips the row, keeps the bonus signals and queues every file", async () => {
    // Arrange
    const { userId, email, fileUrls } = await seedAccountWithEverything();
    stubServices();

    // Act
    await remove(userId);

    // Assert
    expect(await readUser(userId)).toMatchObject({
      email: `deleted-${userId}@deleted.invalid`,
      emailCanonical: email,
      signupIpKey: "203.0.113.7",
      password: null,
      isTester: false,
      emailVerified: false,
      utmSource: null,
      registrationCity: null,
      signupAnonymousId: null,
      tokenVersion: 1,
      deletedAt: expect.any(Date),
    });
    const queued = await db.select().from(blobDeletion);
    expect(queued.map(({ url }) => url)).toEqual(
      expect.arrayContaining(fileUrls)
    );
    // Proven the account's, so the cron does not treat it as nobody's.
    expect(queued.find(({ url }) => url.includes("/generated-"))).toMatchObject(
      {
        isProjectFile: true,
      }
    );
  });

  it("frees the address: a new account, and no bonus for it", async () => {
    // Arrange
    const { userId, email } = await seedAccountWithEverything();
    stubServices();
    await remove(userId);
    const unknown = await getUserByEmail(email);

    // Act
    const again = await createUser(email, PASSWORD, undefined, undefined, {
      ipKey: null,
      deviceId: null,
    });

    // Assert
    expect(unknown).toBeFalsy();
    expect(again.id).not.toBe(userId);
    expect(again.signupBonusWithheldReason).toBe("same_mailbox");
    expect((await readBalance(again.id)).topupAmount).toBe(0);
  });

  it.each([
    ["a wrong password", "wrong", false, "invalid_password"],
    [
      "a provider that does not confirm",
      PASSWORD,
      true,
      "subscription_not_cancelled",
    ],
  ])(
    "changes nothing with %s",
    async (_label, password, isProviderRefusing, kind) => {
      // Arrange
      const { userId } = await seedAccountWithEverything();
      const before = await countRows(userId);
      const account = await readUser(userId);
      stubServices({ isProviderRefusing });

      // Act
      const result = await remove(userId, password);

      // Assert
      expect(result).toEqual({ kind });
      expect(await countRows(userId)).toEqual(before);
      expect(await readUser(userId)).toEqual(account);
      expect(await readBalance(userId)).toMatchObject({
        subscriptionAmount: 500,
      });
    }
  );

  it.each([
    ["no confirmed amount", null],
    ["an amount below the remainder", REMAINDER - 1],
  ])("asks again for %s, before anything changes", async (_label, expected) => {
    // Arrange
    const { userId } = await seedAccountWithEverything();
    const before = await countRows(userId);
    const { cancelled } = stubServices();

    // Act
    const result = await deleteAccount({
      userId,
      proof: { password: PASSWORD },
      expectedForfeitMinor: expected ?? undefined,
      ip: null,
    });

    // Assert
    expect(result).toEqual({
      kind: "balance_changed",
      current: { amountMinor: REMAINDER, currencyCode: "RUB" },
    });
    expect(cancelled).toEqual([]);
    expect(await countRows(userId)).toEqual(before);
  });

  it("lets one of two deletions at once through", async () => {
    // Arrange
    const { userId } = await seedAccountWithEverything();
    stubServices();

    // Act
    const results = await Promise.all([remove(userId), remove(userId)]);

    // Assert
    expect(results.filter(({ kind }) => kind === "deleted")).toHaveLength(1);
    expect(["account_changed", "invalid_password"]).toContain(
      results.find(({ kind }) => kind !== "deleted")?.kind
    );
    expect((await readTransactions(userId)).length).toBe(2);
  });

  it("writes to the old address and sweeps what a request in flight saved", async () => {
    // Arrange
    const { userId, email } = await seedAccountWithEverything();
    const { letters } = stubServices();
    await remove(userId);
    await db.execute(
      `INSERT INTO "Chat" (id, "createdAt", title, "userId") VALUES (gen_random_uuid(), now(), 'late', '${userId}')`
    );

    // Act
    await finishDeletion({ userId, email, sweepDelayMs: 0 });

    // Assert
    expect(letters).toMatchObject([
      { to: email, subject: "Ваш аккаунт GIPITI удалён" },
    ]);
    expect((await countRows(userId)).Chat).toBe(0);
  });
});
