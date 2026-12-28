import { and, eq } from "drizzle-orm";
import type { DatabaseExecutor } from "@/server/db/connection";
import {
  type PaymentIntent,
  paymentIntent,
  type Subscription,
} from "@/server/db/schema";

export type SubscriptionPayment = {
  userId: string;
  plan: Subscription;
  currencyCode: string;
  amountMinor: number;
  transactionId: string | null;
  sessionId: string | null;
  externalSubscriptionId: string | null;
};

type RecordOptions = {
  /** False for a charge that was not put on the balance. */
  isCredited: boolean;
  now: Date;
};

const markSucceeded = async (
  intent: PaymentIntent,
  payment: SubscriptionPayment,
  { isCredited, now }: RecordOptions,
  executor: DatabaseExecutor
): Promise<void> => {
  await executor
    .update(paymentIntent)
    .set({
      status: "succeeded",
      kind: "subscription",
      subscriptionId: payment.plan.id,
      currencyCode: payment.currencyCode,
      amount: payment.amountMinor,
      externalSubscriptionId:
        payment.externalSubscriptionId ?? intent.externalSubscriptionId,
      externalTransactionId:
        payment.transactionId ?? intent.externalTransactionId,
      ...(isCredited
        ? {}
        : { metadata: { ...intent.metadata, isNotCredited: true } }),
      updatedAt: now,
    })
    .where(eq(paymentIntent.id, intent.id));
};

const upsertBySession = async (
  session: string,
  payment: SubscriptionPayment,
  options: RecordOptions,
  executor: DatabaseExecutor
): Promise<void> => {
  const [intent] = await executor
    .select()
    .from(paymentIntent)
    .where(
      and(
        eq(paymentIntent.sessionId, session),
        eq(paymentIntent.userId, payment.userId)
      )
    )
    .limit(1);

  // Recurrent charges echo the original widget Data (same sessionId). Reuse
  // the session intent only for its own payment, otherwise a renewal would
  // overwrite the purchase's transaction id and its refund could not be
  // matched any more.
  const isSessionIntentForThisPayment =
    intent !== undefined &&
    (intent.externalTransactionId === null ||
      payment.transactionId === null ||
      intent.externalTransactionId === payment.transactionId);

  if (intent && !isSessionIntentForThisPayment) {
    await upsertBySession(
      `cp_txn_${payment.transactionId}`,
      payment,
      options,
      executor
    );
    return;
  }

  if (intent) {
    await markSucceeded(intent, payment, options, executor);
    return;
  }

  const { plan } = payment;

  await executor.insert(paymentIntent).values({
    sessionId: session,
    userId: payment.userId,
    kind: "subscription",
    subscriptionId: plan.id,
    currencyCode: payment.currencyCode,
    amount: payment.amountMinor,
    status: "succeeded",
    externalSubscriptionId: payment.externalSubscriptionId,
    externalTransactionId: payment.transactionId,
    expiresAt: options.now,
    metadata: {
      subscriptionCode: plan.code,
      billingPeriod: `${plan.billingPeriodCount} ${plan.billingPeriod}`,
      ...(options.isCredited ? {} : { isNotCredited: true }),
    },
  });
};

/**
 * Mark the intent of a subscription charge succeeded, creating one for a
 * charge that has none (a renewal).
 */
export const recordSubscriptionIntent = async (
  {
    payment,
    transactionIntent,
    ...options
  }: RecordOptions & {
    payment: SubscriptionPayment;
    /** The intent that already carries this transaction id. */
    transactionIntent: PaymentIntent | null;
  },
  executor: DatabaseExecutor
): Promise<void> => {
  if (transactionIntent) {
    await markSucceeded(transactionIntent, payment, options, executor);
    return;
  }

  const session =
    payment.sessionId ??
    (payment.transactionId ? `cp_txn_${payment.transactionId}` : null);

  if (session) {
    await upsertBySession(session, payment, options, executor);
  }
};
