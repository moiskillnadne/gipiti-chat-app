/**
 * Seeding and reading for the tests of payments of a deleted account.
 */
import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { vi } from "vitest";

import { db } from "@/server/db/connection";
import { balance, paymentIntent, user } from "@/server/db/schema";
import { lockSubscriptionOfUser } from "@/server/modules/subscription/queries/lock-subscription-of-user";

import {
  readBalance,
  readTransactions,
  seedPaymentIntent,
  seedUserWithBalance,
} from "./helpers";
import { deliver, payPayload, type SeededPlan } from "./subscription-scenarios";

export const TOPUP_MINOR = 100_000;
/** Long enough for a delivery to reach the lock the test holds. */
const REACH_LOCK_MS = 300;

export const markDeleted = async (userId: string): Promise<void> => {
  await db
    .update(user)
    .set({ deletedAt: new Date() })
    .where(eq(user.id, userId));
};

export const readIntents = (userId: string) =>
  db.select().from(paymentIntent).where(eq(paymentIntent.userId, userId));

/** The `[ops-alert]` line every alert writes. */
export const readAlerts = (): Record<string, unknown>[] =>
  vi
    .mocked(console.error)
    .mock.calls.filter(([message]) => message === "[ops-alert]")
    .map(([, fields]) => fields as Record<string, unknown>);

/** The pools and every ledger row that is not a refund. */
export const readMoney = async (userId: string) => {
  const { subscriptionAmount, topupAmount } = await readBalance(userId);
  const transactions = await readTransactions(userId);

  return {
    subscriptionAmount,
    topupAmount,
    credits: transactions.filter(({ type }) => type !== "refund"),
  };
};

export const NOTHING = { subscriptionAmount: 0, topupAmount: 0, credits: [] };

export const arrangePurchase = async (plan: SeededPlan) => {
  const userId = await seedUserWithBalance();
  const externalId = `sc_${randomUUID()}`;
  const sessionId = `ps_${randomUUID().replaceAll("-", "")}`;
  const payload = payPayload({
    userId,
    plan,
    externalId,
    sessionId,
    transactionId: 100,
  });
  // The first charge of a widget purchase has no recurrent yet at `check`.
  const { SubscriptionId: _, ...checkPayload } = payload;

  return { userId, externalId, payload, checkPayload };
};

export const arrangeTopup = async () => {
  const userId = await seedUserWithBalance();
  const intent = await seedPaymentIntent({
    userId,
    kind: "topup",
    amount: TOPUP_MINOR,
  });
  const payload = {
    AccountId: userId,
    Amount: TOPUP_MINOR / 100,
    Currency: "RUB",
    TransactionId: 200,
    Data: JSON.stringify({ kind: "topup", sessionId: intent.sessionId }),
  };

  return { userId, intent, payload };
};

export const refundPayload = (
  userId: string,
  paymentId: number,
  amount: number
) => ({
  AccountId: userId,
  Amount: amount / 100,
  TransactionId: paymentId + 1,
  PaymentTransactionId: paymentId,
});

/**
 * Delivers `pay` while a deletion holds its lock, so the delivery has passed
 * everything it reads before the lock when the deletion commits.
 */
export const payDuringDeletion = async ({
  userId,
  payload,
  lock,
}: {
  userId: string;
  payload: Record<string, unknown>;
  lock: "subscription" | "balance";
}): Promise<number> => {
  let delivery: Promise<number> = Promise.resolve(-1);
  await db.transaction(async (tx) => {
    if (lock === "subscription") {
      await lockSubscriptionOfUser({ userId }, tx);
    } else {
      await tx
        .select()
        .from(balance)
        .where(eq(balance.userId, userId))
        .for("update");
    }
    delivery = deliver("pay", payload);
    await new Promise((resolve) => setTimeout(resolve, REACH_LOCK_MS));
    await tx
      .update(user)
      .set({ deletedAt: new Date() })
      .where(eq(user.id, userId));
  });

  return await delivery;
};
