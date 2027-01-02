import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/server/db/connection";
import { transaction } from "@/server/db/schema";

/** Transaction types that correspond to real charges from the user's card. */
export const CARD_PAYMENT_TYPES = [
  "subscription_purchase",
  "subscription_renewal",
  "topup_purchase",
] as const;

export type CardPaymentType = (typeof CARD_PAYMENT_TYPES)[number];

export type CardPayment = {
  id: string;
  type: CardPaymentType;
  /** Actual card charge in minor units of the user's currency. */
  chargedMinor: number;
  createdAt: Date;
};

/**
 * What the card was charged for a card-payment transaction row.
 *
 * For subscription rows `Transaction.amount` is the pool-reset delta
 * (`price − previousSubscriptionAmount`), not the card charge. The pool is
 * reset exactly to the plan price, so the charge equals
 * `subscriptionBalanceAfter` unless the row says the card paid something else
 * (`metadata.chargedMinor`, a discounted charge). Top-up rows credit the pool
 * 1:1, so `amount` is the charge.
 */
export const chargedMinorOf = (row: {
  type: string;
  amount: number;
  subscriptionBalanceAfter: number;
  metadata?: { chargedMinor?: unknown } | null;
}): number => {
  if (row.type === "topup_purchase") {
    return row.amount;
  }
  const charged = row.metadata?.chargedMinor;

  return typeof charged === "number" ? charged : row.subscriptionBalanceAfter;
};

/**
 * Recent card charges (subscription purchases/renewals and top-ups) for the
 * payment-history block on the manage-subscription page.
 *
 * For subscription rows `Transaction.amount` is the pool-reset delta
 * (`price − previousSubscriptionAmount`), not the card charge. The charge
 * equals `subscriptionBalanceAfter` because the pool is reset exactly to the
 * plan price. Top-up rows credit the pool 1:1, so `amount` is the charge.
 */
export async function getCardPayments({
  userId,
  limit = 10,
}: {
  userId: string;
  limit?: number;
}): Promise<CardPayment[]> {
  const rows = await db
    .select({
      id: transaction.id,
      type: transaction.type,
      amount: transaction.amount,
      subscriptionBalanceAfter: transaction.subscriptionBalanceAfter,
      metadata: transaction.metadata,
      createdAt: transaction.createdAt,
    })
    .from(transaction)
    .where(
      and(
        eq(transaction.userId, userId),
        inArray(transaction.type, [...CARD_PAYMENT_TYPES])
      )
    )
    .orderBy(desc(transaction.createdAt))
    .limit(limit);

  return rows.map((row) => ({
    id: row.id,
    type: row.type as CardPaymentType,
    chargedMinor: chargedMinorOf(row),
    createdAt: row.createdAt,
  }));
}
