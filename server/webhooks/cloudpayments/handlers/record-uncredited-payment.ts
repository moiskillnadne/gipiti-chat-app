import { db } from "@/server/db/connection";
import { type PaymentIntent, paymentIntent } from "@/server/db/schema";

/**
 * Keep a charge that `pay` acknowledges without crediting (a second payment of
 * one top-up, a test plan bought by a non-tester, a wrong top-up amount). The
 * record is an intent of its own, so a refund of the charge finds it at once,
 * takes nothing off the balance and needs nobody.
 */
export const recordUncreditedPayment = async ({
  userId,
  kind,
  subscriptionId,
  amountMinor,
  transactionId,
}: {
  userId: string;
  kind: PaymentIntent["kind"];
  subscriptionId?: string;
  amountMinor: number;
  transactionId: string | null;
}): Promise<void> => {
  if (transactionId === null) {
    return;
  }

  await db
    .insert(paymentIntent)
    .values({
      // The session of this transaction alone, so a repeat changes nothing.
      sessionId: `cp_txn_${transactionId}`,
      userId,
      kind,
      subscriptionId,
      currencyCode: "RUB",
      amount: amountMinor,
      status: "succeeded",
      externalTransactionId: transactionId,
      expiresAt: new Date(),
      metadata: { isNotCredited: true },
    })
    .onConflictDoNothing({ target: paymentIntent.sessionId });
};
