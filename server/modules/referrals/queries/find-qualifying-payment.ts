import { and, asc, eq, gte, type SQL, sql } from "drizzle-orm";

import {
  DEFAULT_CURRENCY_CODE,
  REFERRAL_MIN_PAYMENT_MAJOR_UNITS,
  RUB_MINOR_UNITS,
} from "@/lib/billing/constants";
import { majorToMinorUnits } from "@/lib/billing/money";
import type { DatabaseExecutor } from "@/server/db/connection";
import { paymentIntent } from "@/server/db/schema";

export type QualifyingPayment = {
  intentId: string;
  amountMinor: number;
  paidAt: Date;
};

/**
 * A payment that was put on the balance, in rubles, large enough to pay a
 * referral bonus.
 */
export const isQualifyingPayment = (): SQL | undefined =>
  and(
    eq(paymentIntent.status, "succeeded"),
    eq(paymentIntent.currencyCode, DEFAULT_CURRENCY_CODE),
    gte(
      paymentIntent.amount,
      majorToMinorUnits(REFERRAL_MIN_PAYMENT_MAJOR_UNITS, RUB_MINOR_UNITS)
    ),
    sql`coalesce(${paymentIntent.metadata}->>'isNotCredited', 'false') <> 'true'`
  );

/**
 * The account's first qualifying payment. "First" is by the time the intent was
 * credited (`updatedAt`, which a succeeded intent is not written again after),
 * not by when its widget was opened; the id breaks a tie.
 */
export const findQualifyingPayment = async (
  userId: string,
  executor: DatabaseExecutor
): Promise<QualifyingPayment | null> => {
  const [payment] = await executor
    .select({
      intentId: paymentIntent.id,
      amountMinor: paymentIntent.amount,
      paidAt: paymentIntent.updatedAt,
    })
    .from(paymentIntent)
    .where(and(eq(paymentIntent.userId, userId), isQualifyingPayment()))
    .orderBy(asc(paymentIntent.updatedAt), asc(paymentIntent.id))
    .limit(1);

  return payment ?? null;
};
