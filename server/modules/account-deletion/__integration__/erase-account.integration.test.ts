/**
 * The deletion's transaction: the locks the payment webhooks rely on, and the
 * code of an account without a password.
 */
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { db } from "@/server/db/connection";
import { balance, userSubscription } from "@/server/db/schema";
import { deleteAccount } from "@/server/modules/account-deletion/delete-account";
import { eraseAccount } from "@/server/modules/account-deletion/erase-account";
import { requestDeletionCode } from "@/server/modules/account-deletion/request-deletion-code";
import { lockSubscriptionOfUser } from "@/server/modules/subscription/queries/lock-subscription-of-user";
import { TEST_BLOB_TOKEN } from "@/server/modules/uploads/__integration__/fake-blob-store";
import {
  closeDatabaseConnection,
  readBalance,
  readUserSubscriptions,
  resetMoneyTables,
  seedCurrency,
} from "@/tests/integration/helpers";

import {
  countRows,
  readUser,
  seedAccountWithEverything,
} from "./account-with-everything";
import { stubServices } from "./stub-services";

/** Long enough for the deletion to reach the lock the test holds. */
const REACH_LOCK_MS = 300;
const LETTER_CODE = /\b\d{6}\b/;

const wait = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, REACH_LOCK_MS));

const erase = (userId: string, expectedForfeitMinor = 300) =>
  eraseAccount({ userId, tokenVersion: 0, expectedForfeitMinor });

/** Whether the deletion stayed waiting while `hold` had its lock. */
const waitsFor = async (
  userId: string,
  hold: (tx: Parameters<Parameters<typeof db.transaction>[0]>[0]) => unknown
): Promise<boolean> => {
  let isDone = false;
  let erasing: Promise<unknown> = Promise.resolve();
  let isWaiting = false;
  await db.transaction(async (tx) => {
    await hold(tx);
    erasing = erase(userId).then(() => {
      isDone = true;
    });
    await wait();
    isWaiting = !isDone;
  });
  await erasing;

  return isWaiting;
};

describe("the transaction of a deletion", () => {
  beforeEach(async () => {
    await resetMoneyTables();
    await seedCurrency();
    vi.spyOn(console, "log").mockReturnValue(undefined);
    vi.spyOn(console, "info").mockReturnValue(undefined);
    vi.spyOn(console, "warn").mockReturnValue(undefined);
    vi.spyOn(console, "error").mockReturnValue(undefined);
  });

  afterAll(async () => {
    await closeDatabaseConnection();
  });

  it("takes the user's subscription lock, which pay and recurrent hold", async () => {
    const { userId } = await seedAccountWithEverything();

    // Cancelled, as after a confirmed cancel.
    await db
      .update(userSubscription)
      .set({ cancelAtPeriodEnd: true })
      .where(eq(userSubscription.userId, userId));

    expect(
      await waitsFor(userId, (tx) => lockSubscriptionOfUser({ userId }, tx))
    ).toBe(true);
    expect((await readUser(userId)).deletedAt).not.toBeNull();
  });

  it("takes the balance lock, which a top-up holds", async () => {
    const { userId } = await seedAccountWithEverything();
    await db
      .update(userSubscription)
      .set({ cancelAtPeriodEnd: true })
      .where(eq(userSubscription.userId, userId));

    expect(
      await waitsFor(userId, (tx) =>
        tx
          .select()
          .from(balance)
          .where(eq(balance.userId, userId))
          .for("update")
      )
    ).toBe(true);
  });

  it("gives up, with nothing written, when a lock stays taken", async () => {
    const { userId } = await seedAccountWithEverything();
    await db
      .update(userSubscription)
      .set({ cancelAtPeriodEnd: true })
      .where(eq(userSubscription.userId, userId));
    const before = await countRows(userId);
    let result: unknown;

    await db.transaction(async (tx) => {
      await tx
        .select()
        .from(balance)
        .where(eq(balance.userId, userId))
        .for("update");
      result = await erase(userId);
    });

    expect(result).toEqual({ kind: "busy" });
    expect(await countRows(userId)).toEqual(before);
    expect((await readUser(userId)).deletedAt).toBeNull();
  }, 15_000);

  it("erases nothing when a file of a message cannot be queued", async () => {
    // Only the message names this file, and its queueing is what fails.
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", TEST_BLOB_TOKEN);
    const { userId } = await seedAccountWithEverything();
    await db
      .update(userSubscription)
      .set({ cancelAtPeriodEnd: true })
      .where(eq(userSubscription.userId, userId));
    const before = await countRows(userId);
    await db.execute(
      `CREATE OR REPLACE FUNCTION fail_queueing() RETURNS trigger AS $$
       BEGIN RAISE EXCEPTION 'injected' USING ERRCODE = '57014'; END
       $$ LANGUAGE plpgsql`
    );
    await db.execute(
      `CREATE TRIGGER fail_queueing BEFORE INSERT ON "BlobDeletion"
       FOR EACH ROW WHEN (NEW.url LIKE '%/attached.png')
       EXECUTE FUNCTION fail_queueing()`
    );

    const result = await erase(userId).finally(async () => {
      await db.execute("DROP FUNCTION fail_queueing() CASCADE");
      vi.unstubAllEnvs();
    });

    expect(result).toEqual({ kind: "busy" });
    expect(await countRows(userId)).toEqual(before);
    expect((await readUser(userId)).deletedAt).toBeNull();
  });

  it("makes the balance row of an account that has none", async () => {
    const { userId } = await seedAccountWithEverything();
    await db.delete(balance).where(eq(balance.userId, userId));
    // Nothing is left, so nothing has to be confirmed.
    stubServices();
    await db
      .update(userSubscription)
      .set({ cancelAtPeriodEnd: true })
      .where(eq(userSubscription.userId, userId));

    await erase(userId);

    expect(await readBalance(userId)).toMatchObject({ topupAmount: 0 });
  });

  it("closes every subscription row of the account", async () => {
    const { userId } = await seedAccountWithEverything();
    const [row] = await readUserSubscriptions(userId);
    await db
      .update(userSubscription)
      .set({ cancelAtPeriodEnd: true })
      .where(eq(userSubscription.userId, userId));
    await db.insert(userSubscription).values({
      ...row,
      id: undefined,
      status: "past_due",
      cancelAtPeriodEnd: true,
    });

    await erase(userId);

    expect(
      (await readUserSubscriptions(userId)).map(({ status }) => status)
    ).toEqual(["cancelled", "cancelled"]);
  });

  it("rolls back when a recurrent is live again", async () => {
    // A charge or a resume came after the cancel: the row is not cancelled.
    const { userId } = await seedAccountWithEverything();
    const before = await countRows(userId);

    const result = await erase(userId);

    expect(result).toEqual({ kind: "subscription_not_cancelled" });
    expect(await countRows(userId)).toEqual(before);
    expect((await readUser(userId)).deletedAt).toBeNull();
  });

  it("checks the confirmed amount again under the balance lock", async () => {
    // The balance grew after the first look at it.
    const { userId } = await seedAccountWithEverything();
    await db
      .update(userSubscription)
      .set({ cancelAtPeriodEnd: true })
      .where(eq(userSubscription.userId, userId));
    const before = await countRows(userId);

    const result = await erase(userId, 299);

    expect(result).toEqual({
      kind: "balance_changed",
      current: { amountMinor: 300, currencyCode: "RUB" },
    });
    expect(await countRows(userId)).toEqual(before);
    expect((await readUser(userId)).deletedAt).toBeNull();
  });

  it("does nothing for a proof made before the sessions ended", async () => {
    const { userId } = await seedAccountWithEverything({ tokenVersion: 3 });

    const result = await eraseAccount({ userId, tokenVersion: 2 });

    expect(result).toEqual({ kind: "account_changed" });
    expect((await readUser(userId)).deletedAt).toBeNull();
  });

  it("deletes an account without a password on the mailed code, once", async () => {
    // Arrange
    const { userId, email } = await seedAccountWithEverything({
      password: null,
    });
    const { letters } = stubServices();
    const sent = await requestDeletionCode({ userId, ip: null });
    const again = await requestDeletionCode({ userId, ip: null });
    const code = LETTER_CODE.exec(letters[0].text)?.[0] ?? "";
    const prove = (value: string) =>
      deleteAccount({
        userId,
        proof: { code: value },
        expectedForfeitMinor: 300,
        ip: null,
      });

    // Act
    const wrong = await prove(code === "000000" ? "000001" : "000000");
    const withPassword = await deleteAccount({
      userId,
      proof: { password: "anything" },
      expectedForfeitMinor: 300,
      ip: null,
    });
    const right = await prove(code);

    // Assert
    expect(sent).toEqual({ status: "sent" });
    expect(again.status).toBe("wait");
    expect(letters).toMatchObject([{ to: email }]);
    expect(wrong).toEqual({ kind: "invalid_code" });
    expect(withPassword).toEqual({ kind: "invalid_password" });
    expect(right).toEqual({ kind: "deleted", email });
  });

  it("refuses a code for an account that has a password", async () => {
    const { userId } = await seedAccountWithEverything();

    expect(await requestDeletionCode({ userId, ip: null })).toEqual({
      status: "password_required",
    });
  });
});
