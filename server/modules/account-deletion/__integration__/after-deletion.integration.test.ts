/**
 * What follows a deletion: the hourly sweep, the writers of access secrets
 * that must leave a deleted account alone, and the alert of a late charge.
 */
import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { db } from "@/server/db/connection";
import { chat, referral, user, userSubscription } from "@/server/db/schema";
import { eraseAccount } from "@/server/modules/account-deletion/erase-account";
import { sweepDeletedAccounts } from "@/server/modules/account-deletion/sweep-deleted-accounts";
import { chargeUsageSafe } from "@/server/modules/billing/charge-usage-safe";
import { setEmailVerificationCode } from "@/server/modules/users/queries/set-email-verification-code";
import { setPasswordResetToken } from "@/server/modules/users/queries/set-password-reset-token";
import { updateUserPassword } from "@/server/modules/users/queries/update-user-password";
import {
  closeDatabaseConnection,
  readUserSubscriptions,
  resetMoneyTables,
  seedCurrency,
  seedFxRate,
} from "@/tests/integration/helpers";

import {
  countRows,
  readUser,
  seedAccountWithEverything,
} from "./account-with-everything";

const DAY_MS = 24 * 60 * 60 * 1000;

/** An account with everything, deleted as after a confirmed cancel. */
const seedDeletedAccount = async () => {
  const account = await seedAccountWithEverything();
  await db
    .update(userSubscription)
    .set({ cancelAtPeriodEnd: true, cardMask: "Visa ****0000" })
    .where(eq(userSubscription.userId, account.userId));
  const erased = await eraseAccount({
    userId: account.userId,
    tokenVersion: 0,
    expectedForfeitMinor: 300,
  });

  return { ...account, erased };
};

const saveLateChat = async (userId: string): Promise<void> => {
  await db
    .insert(chat)
    .values({ userId, title: "late", createdAt: new Date() });
};

const readAlertKeys = (): unknown[] =>
  vi
    .mocked(console.error)
    .mock.calls.filter(([message]) => message === "[ops-alert]")
    .map(([, fields]) => (fields as { key: string }).key);

describe("after a deletion", () => {
  beforeEach(async () => {
    await resetMoneyTables();
    await seedCurrency();
    await seedFxRate(80);
    vi.spyOn(console, "log").mockReturnValue(undefined);
    vi.spyOn(console, "info").mockReturnValue(undefined);
    vi.spyOn(console, "warn").mockReturnValue(undefined);
    vi.spyOn(console, "error").mockReturnValue(undefined);
  });

  afterAll(async () => {
    await closeDatabaseConnection();
  });

  it("hands over the connections to revoke and keeps no card", async () => {
    const { userId, erased } = await seedDeletedAccount();

    expect(erased).toMatchObject({
      kind: "erased",
      connections: [{ provider: "linear" }],
    });
    expect(await readUserSubscriptions(userId)).toMatchObject([
      { cardToken: null, cardMask: null },
    ]);
  });

  it("pays no inviter for a deleted friend, as the offer says", async () => {
    const { userId } = await seedDeletedAccount();

    const [asFriend] = await db
      .select()
      .from(referral)
      .where(eq(referral.friendUserId, userId));

    expect(asFriend).toMatchObject({
      referrerOutcome: "unavailable",
      friendBonusMinor: 0,
      referrerSettledAt: expect.any(Date),
    });
  });

  it("sweeps what was saved late, for two days", async () => {
    const recent = await seedDeletedAccount();
    const old = await seedDeletedAccount();
    await db
      .update(user)
      .set({ deletedAt: new Date(Date.now() - 3 * DAY_MS) })
      .where(eq(user.id, old.userId));
    await saveLateChat(recent.userId);
    await saveLateChat(old.userId);

    const result = await sweepDeletedAccounts();

    expect(result).toEqual({
      sweptCount: 1,
      failedCount: 0,
      deferredCount: 0,
    });
    expect((await countRows(recent.userId)).Chat).toBe(0);
    expect((await countRows(old.userId)).Chat).toBe(1);
  });

  it("starts no account once its time is up", async () => {
    const { userId } = await seedDeletedAccount();
    await saveLateChat(userId);

    const result = await sweepDeletedAccounts(new Date(), { timeBudgetMs: 0 });

    expect(result).toEqual({
      sweptCount: 0,
      failedCount: 0,
      deferredCount: 1,
    });
    expect((await countRows(userId)).Chat).toBe(1);
  });

  it("writes no access secret to a deleted account", async () => {
    const { userId } = await seedDeletedAccount();
    const stub = (await readUser(userId)).email;
    const secret = {
      hashedToken: "hash",
      expiresAt: new Date(Date.now() + DAY_MS),
    };

    await setPasswordResetToken({ userId, ...secret });
    await setEmailVerificationCode({
      email: stub,
      hashedCode: "hash",
      expiresAt: secret.expiresAt,
    });
    const updated = await updateUserPassword({
      userId,
      hashedPassword: "hash",
    });

    expect(updated).toEqual([]);
    expect(await readUser(userId)).toMatchObject({
      password: null,
      resetPasswordToken: null,
      emailVerificationCode: null,
    });
  });

  it("asks nobody to charge a deleted account by hand", async () => {
    const { userId } = await seedDeletedAccount();
    const live = await seedAccountWithEverything();
    // The chat is gone, so the charge fails on its key.
    const charge = (payer: string) =>
      chargeUsageSafe({ userId: payer, usdCost: 0.01, chatId: randomUUID() });

    await charge(userId);
    const afterDeleted = readAlertKeys();
    await charge(live.userId);

    expect(afterDeleted).toEqual([]);
    expect(readAlertKeys()).toEqual(["chat-charge-failed"]);
  });
});
