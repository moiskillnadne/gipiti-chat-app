import { eq } from "drizzle-orm";

import { db } from "@/server/db/connection";
import { paymentIntent, referral } from "@/server/db/schema";

import type { ReferrerNotice } from "./notify-referrer";
import { reconcileReferral } from "./reconcile-referral";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Who a payment notification is about. */
export type PaymentReference = {
  /** `AccountId`: our user id, but free text in a hand-made order. */
  accountId: string | null;
  /** The CloudPayments id of the payment. */
  paymentTransactionId: string | null;
};

/**
 * One indexed read by the friend's id; the payment's id is used only when the
 * notification names no account of ours.
 */
const findReferralId = async ({
  accountId,
  paymentTransactionId,
}: PaymentReference): Promise<string | null> => {
  if (accountId && UUID_PATTERN.test(accountId)) {
    const [friendReferral] = await db
      .select({ id: referral.id })
      .from(referral)
      .where(eq(referral.friendUserId, accountId))
      .limit(1);

    return friendReferral?.id ?? null;
  }

  if (!paymentTransactionId) {
    return null;
  }

  const [row] = await db
    .select({ id: referral.id })
    .from(paymentIntent)
    .innerJoin(referral, eq(referral.friendUserId, paymentIntent.userId))
    .where(eq(paymentIntent.externalTransactionId, paymentTransactionId))
    .limit(1);

  return row?.id ?? null;
};

/** Reconciles the referral of the payer, when the payer was invited. */
export const reconcilePaymentReferral = async (
  reference: PaymentReference
): Promise<ReferrerNotice | null> => {
  const referralId = await findReferralId(reference);

  return referralId ? await reconcileReferral(referralId) : null;
};
