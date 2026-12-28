import { eq } from "drizzle-orm";

import { db } from "@/server/db/connection";
import { type PaymentIntent, paymentIntent } from "@/server/db/schema";
import { describeErrorSafely } from "@/server/modules/alerts/describe-error-safely";
import { alertPaymentProblem } from "./payment-alerts";

type CreditedIntent = Pick<PaymentIntent, "userId" | "externalTransactionId">;

/**
 * Alerts when a top-up intent that was already credited is paid again with
 * another transaction: the person paid twice and was credited once. A repeated
 * notification of the credited transaction stays quiet. True when the intent
 * is known to hold another transaction, so this one is a charge of its own.
 */
export const alertSecondTopupPayment = (
  intent: CreditedIntent,
  transactionId: string | null
): boolean => {
  if (
    transactionId === null ||
    intent.externalTransactionId === transactionId
  ) {
    return false;
  }

  alertPaymentProblem({
    problem: "topup_paid_twice",
    title: "Пополнение оплачено дважды, а зачислено один раз",
    transactionId,
    userId: intent.userId,
    details: { creditedTransactionId: intent.externalTransactionId },
  });

  return intent.externalTransactionId !== null;
};

/**
 * The same for a delivery that lost the race for the credit: the intent is read
 * again to see which transaction won. Never throws, so the answer to the
 * provider cannot change.
 */
export const alertSecondTopupPaymentById = async (
  intentId: string,
  transactionId: string | null
): Promise<boolean> => {
  try {
    const [intent] = await db
      .select({
        userId: paymentIntent.userId,
        externalTransactionId: paymentIntent.externalTransactionId,
      })
      .from(paymentIntent)
      .where(eq(paymentIntent.id, intentId))
      .limit(1);

    return intent ? alertSecondTopupPayment(intent, transactionId) : false;
  } catch (error) {
    console.error(
      "[CloudPayments:Pay][Topup] Could not check a second payment",
      {
        transactionId,
        ...describeErrorSafely(error),
      }
    );
    return false;
  }
};
