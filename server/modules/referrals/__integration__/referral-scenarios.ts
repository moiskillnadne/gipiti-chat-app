import { randomUUID } from "node:crypto";

import { and, asc, eq } from "drizzle-orm";
import { vi } from "vitest";

import { db } from "@/server/db/connection";
import {
  type PaymentIntent,
  paymentIntent,
  type Referral,
  referral,
  type Transaction,
  transaction,
  user,
} from "@/server/db/schema";
import { applyPaymentRefund } from "@/server/modules/billing/refund";
import { recordReferral } from "@/server/modules/referrals/record-referral";
import {
  seedPaymentIntent,
  seedUserWithBalance,
} from "@/tests/integration/helpers";

export const DAY_MS = 24 * 60 * 60 * 1000;

export const PAYMENT_MINOR = 99_900;
export const BONUS_MINOR = 15_000;

export const inDays = (days: number): Date =>
  new Date(Date.now() + days * DAY_MS);

export const seedReferrer = async (): Promise<{
  id: string;
  code: string;
}> => {
  const id = await seedUserWithBalance();
  const [row] = await db
    .update(user)
    .set({ emailVerified: true })
    .where(eq(user.id, id))
    .returning({ code: user.referralCode });

  return { id, code: row.code };
};

export const readReferral = async (friendId: string): Promise<Referral> => {
  const [row] = await db
    .select()
    .from(referral)
    .where(eq(referral.friendUserId, friendId));

  return row;
};

/** A new account that came through the inviter's link. */
export const seedFriend = async (
  code: string,
  topupAmount = 0
): Promise<{ id: string; referralId: string }> => {
  const id = await seedUserWithBalance({ topupAmount });
  await recordReferral({ friendUserId: id, referralCode: code });
  const row = await readReferral(id);

  return { id, referralId: row?.id };
};

/** A credited payment, as the pay webhook leaves it. */
export const seedPaid = async (
  userId: string,
  {
    amount = PAYMENT_MINOR,
    paidAt = new Date(),
    createdAt,
    isNotCredited = false,
  }: {
    amount?: number;
    paidAt?: Date;
    createdAt?: Date;
    isNotCredited?: boolean;
  } = {}
): Promise<PaymentIntent> => {
  const intent = await seedPaymentIntent({
    userId,
    kind: "topup",
    amount,
    status: "succeeded",
    externalTransactionId: randomUUID(),
    createdAt,
  });
  const [updated] = await db
    .update(paymentIntent)
    .set({
      updatedAt: paidAt,
      metadata: isNotCredited ? { isNotCredited: true } : null,
    })
    .where(eq(paymentIntent.id, intent.id))
    .returning();

  return updated;
};

export const refund = async (
  intent: PaymentIntent,
  refundAmount: number
): Promise<void> => {
  await applyPaymentRefund({
    intent,
    paymentTransactionId: intent.externalTransactionId ?? "",
    refundTransactionId: randomUUID(),
    refundAmount,
  });
};

/** The referral ledger rows of one account, oldest first. */
export const readBonusRows = async (
  userId: string,
  type: "referral_bonus" | "referral_friend_bonus"
): Promise<Transaction[]> =>
  await db
    .select()
    .from(transaction)
    .where(and(eq(transaction.userId, userId), eq(transaction.type, type)))
    .orderBy(asc(transaction.createdAt));

/** Answers every outbound call as Resend does; returns the recipients. */
export const stubEmails = (): string[] => {
  const recipients: string[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation((_input, init) => {
    const { to } = JSON.parse(String(init?.body)) as { to: string };
    recipients.push(to);
    return Promise.resolve(Response.json({ id: "email-id" }));
  });

  return recipients;
};
